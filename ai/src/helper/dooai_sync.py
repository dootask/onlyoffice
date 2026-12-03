"""Doo AI 无人值守后台模型自动同步。

通过应用中心通用后台能力（DOOTASK_APP_ID + APP_SECRET 换取 dts_ 后台服务令牌）
定时读取主程序 aibotSetting 中的 Doo AI 配置，拉取官方网关 /v1/models 对话模型列表，
按与前端一致的合并规则全量对齐并写回：
- 仅在网关返回非空列表时生效，网络/接口异常绝不清空本地模型
- 保留管理员本地设置的显示名称、思考档位、隐藏状态与排序
- 网关新增模型自动追加，已下架/无权访问的模型自动移除，失效默认模型自动修复
- 经主 Redis 分布式锁 + 30 分钟冷却协调，多 uvicorn worker 不重复执行
"""

import asyncio
import hashlib
import json
import logging
import os
import time
from typing import Any, Dict, List, Optional, Tuple

import httpx

from helper.config import MAIN_SERVER_URL

logger = logging.getLogger("ai.dooai_sync")

THINKING_EFFORTS = ("off", "low", "medium", "high")
INITIAL_DELAY_SECONDS = 45
TICK_SECONDS = 300
SYNC_COOLDOWN_SECONDS = 1800  # 30 分钟
SYNC_RETRY_SECONDS = 300      # 失败 5 分钟退避
LOCK_TTL_SECONDS = 90
TOKEN_REFRESH_MARGIN = 300

_LOCK_KEY = "dooai_sync:lock"
_COOLDOWN_PREFIX = "dooai_sync:cooldown:"

# 进程内缓存短期 dts_ 令牌，过期前自动刷新
_cached_token: Tuple[str, float] = ("", 0.0)


def _app_credentials() -> Tuple[str, str]:
    app_id = (os.environ.get("DOOTASK_APP_ID") or os.environ.get("APP_ID") or "").strip()
    secret = (os.environ.get("APP_SECRET") or "").strip()
    return app_id, secret


def _normalize_thinking(value: Any) -> str:
    text = str(value or "").strip().lower()
    return text if text in THINKING_EFFORTS else "off"


def parse_stored_models(raw: Any) -> List[Dict[str, Any]]:
    """解析本地存储的 dooai_models（JSON 数组或旧换行格式），保留 hidden 标记。"""
    items_raw: Optional[List[Any]] = None
    if isinstance(raw, list):
        items_raw = raw
    else:
        text = str(raw or "").strip()
        if not text:
            return []
        if text.startswith("["):
            try:
                decoded = json.loads(text)
                if isinstance(decoded, list):
                    items_raw = decoded
            except ValueError:
                items_raw = None
        if items_raw is None:
            items_raw = [line.strip() for line in text.splitlines() if line.strip()]

    result: List[Dict[str, Any]] = []
    for item in items_raw:
        if isinstance(item, dict):
            model_id = str(item.get("id") or item.get("value") or "").strip()
            if not model_id:
                continue
            name = str(item.get("name") or item.get("label") or "").strip()
            result.append({
                "id": model_id,
                "name": name or model_id,
                "thinking": _normalize_thinking(item.get("thinking")),
                "hidden": bool(item.get("hidden")),
            })
        else:
            parts = [p.strip() for p in str(item).split("|", 1)]
            model_id = parts[0] if parts else ""
            if not model_id:
                continue
            name = parts[1] if len(parts) > 1 and parts[1] else model_id
            result.append({
                "id": model_id,
                "name": name,
                "thinking": "off",
                "hidden": False,
            })
    return result


def serialize_models(models: List[Dict[str, Any]]) -> str:
    """与前端 serializeModels 保持一致的 JSON 序列化格式（仅 hidden=True 时写出 hidden）。"""
    out: List[Dict[str, Any]] = []
    for m in models:
        model_id = str(m.get("id") or "").strip()
        if not model_id:
            continue
        name = str(m.get("name") or "").strip() or model_id
        entry: Dict[str, Any] = {
            "id": model_id,
            "name": name,
            "thinking": _normalize_thinking(m.get("thinking")),
        }
        if m.get("hidden"):
            entry["hidden"] = True
        out.append(entry)
    if not out:
        return ""
    return json.dumps(out, ensure_ascii=False, separators=(",", ":"))


def merge_models(setting: Dict[str, Any], gateway_models: List[Dict[str, Any]]) -> Dict[str, str]:
    """将网关对话模型列表与本地 dooai_models 全量对齐，返回需写回的键（无变化返回空 dict）。"""
    fetched: List[Dict[str, Any]] = []
    fetched_by_id: Dict[str, Dict[str, Any]] = {}
    for item in gateway_models:
        if not isinstance(item, dict):
            continue
        model_id = str(item.get("id") or "").strip()
        if not model_id or model_id in fetched_by_id:
            continue
        label = str(item.get("display_name") or item.get("label") or item.get("name") or "").strip()
        entry = {
            "id": model_id,
            "name": label or model_id,
            "thinking": "off",
            "hidden": False,
        }
        fetched.append(entry)
        fetched_by_id[model_id] = entry

    if not fetched:
        return {}

    current = parse_stored_models(setting.get("dooai_models"))
    merged: List[Dict[str, Any]] = []
    kept_ids = set()

    for item in current:
        model_id = item["id"]
        remote = fetched_by_id.get(model_id)
        if not remote or model_id in kept_ids:
            continue
        kept_ids.add(model_id)
        name = item["name"]
        if (not name or name == model_id) and remote["name"] != model_id:
            name = remote["name"]
        merged.append({
            "id": model_id,
            "name": name or model_id,
            "thinking": item["thinking"],
            "hidden": item["hidden"],
        })

    for item in fetched:
        if item["id"] not in kept_ids:
            merged.append(item)

    updates: Dict[str, str] = {}
    next_serialized = serialize_models(merged)
    if next_serialized != serialize_models(current):
        updates["dooai_models"] = next_serialized

    selected = str(setting.get("dooai_model") or "").strip()
    visible = [m for m in merged if not m["hidden"]]
    valid_targets = visible if visible else merged
    if valid_targets and not any(m["id"] == selected for m in valid_targets):
        updates["dooai_model"] = valid_targets[0]["id"]

    return updates


async def _get_service_token(client: httpx.AsyncClient, app_id: str, secret: str, *, force_refresh: bool = False) -> str:
    global _cached_token
    now = time.monotonic()
    if not force_refresh and _cached_token[0] and _cached_token[1] - TOKEN_REFRESH_MARGIN > now:
        return _cached_token[0]

    url = f"{MAIN_SERVER_URL.rstrip('/')}/api/apps/service_token"
    resp = await client.post(url, json={"appid": app_id, "secret": secret})
    body = resp.json()
    if resp.status_code != 200 or not isinstance(body, dict) or body.get("ret") != 1:
        msg = body.get("msg") if isinstance(body, dict) else resp.text
        raise RuntimeError(f"issue service_token failed: {msg}")
    data = body.get("data") or {}
    token = str(data.get("token") or "").strip()
    expires_in = int(data.get("expires_in") or 7200)
    if not token:
        raise RuntimeError("empty service_token")
    _cached_token = (token, now + expires_in)
    return token


async def _aibot_request(
    client: httpx.AsyncClient,
    app_id: str,
    secret: str,
    method: str,
    *,
    params: Optional[Dict[str, Any]] = None,
    payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    url = f"{MAIN_SERVER_URL.rstrip('/')}/api/system/setting/aibot"
    for attempt in range(2):
        token = await _get_service_token(client, app_id, secret, force_refresh=(attempt > 0))
        headers = {"Authorization": f"Bearer {token}"}
        resp = await client.request(method, url, params=params, json=payload, headers=headers)
        body = resp.json()
        if isinstance(body, dict) and body.get("ret") == -1 and attempt == 0:
            # 令牌过期或安装标记更新，清缓存重试一次
            continue
        return body if isinstance(body, dict) else {}
    return {}


async def _fetch_gateway_models(client: httpx.AsyncClient, base_url: str, key: str) -> Optional[List[Dict[str, Any]]]:
    url = f"{base_url.rstrip('/')}/models"
    resp = await client.get(url, headers={"Authorization": f"Bearer {key}"})
    if resp.status_code != 200:
        return None
    body = resp.json()
    items = body.get("data") if isinstance(body, dict) else None
    if not isinstance(items, list) or not items:
        return None
    return [item for item in items if isinstance(item, dict) and item.get("id")]


async def sync_once(redis_manager: Any, *, force: bool = False, client: Optional[httpx.AsyncClient] = None) -> bool:
    """执行一轮 Doo AI 模型列表同步。返回 True 表示确实写入了更新。"""
    app_id, secret = _app_credentials()
    if not app_id or not secret:
        return False

    acquired = await redis_manager.set_cache(_LOCK_KEY, "1", nx=True, ex=LOCK_TTL_SECONDS)
    if not acquired:
        return False

    owns_client = client is None
    if client is None:
        client = httpx.AsyncClient(timeout=20)

    try:
        res = await _aibot_request(
            client, app_id, secret, "GET", params={"type": "get", "filter": "dooai"}
        )
        if res.get("ret") != 1 or not isinstance(res.get("data"), dict):
            return False
        setting = res["data"]
        key = str(setting.get("dooai_key") or "").strip()
        base_url = str(setting.get("dooai_base_url") or "").strip().rstrip("/")
        if not key or not base_url:
            return False

        fp = hashlib.sha256(f"{base_url}|{key}".encode("utf-8")).hexdigest()[:16]
        cooldown_key = f"{_COOLDOWN_PREFIX}{fp}"
        if not force and await redis_manager.get_cache(cooldown_key):
            return False

        try:
            fetched = await _fetch_gateway_models(client, base_url, key)
        except Exception as exc:
            logger.warning("Doo AI gateway models fetch failed: %s", exc)
            await redis_manager.set_cache(cooldown_key, "1", ex=SYNC_RETRY_SECONDS)
            return False

        if not fetched:
            await redis_manager.set_cache(cooldown_key, "1", ex=SYNC_RETRY_SECONDS)
            return False

        # 请求完成后重读最新配置，避免覆盖期间管理员的改动或已切换的账号
        latest_res = await _aibot_request(
            client, app_id, secret, "GET", params={"type": "get", "filter": "dooai"}
        )
        if latest_res.get("ret") != 1 or not isinstance(latest_res.get("data"), dict):
            return False
        latest = latest_res["data"]
        if (
            str(latest.get("dooai_key") or "").strip() != key
            or str(latest.get("dooai_base_url") or "").strip().rstrip("/") != base_url
        ):
            return False

        updates = merge_models(latest, fetched)
        await redis_manager.set_cache(cooldown_key, "1", ex=SYNC_COOLDOWN_SECONDS)
        if not updates:
            return False

        save_res = await _aibot_request(
            client,
            app_id,
            secret,
            "POST",
            payload={"type": "save", "filter": "dooai", **updates},
        )
        if save_res.get("ret") != 1:
            logger.info("Doo AI models auto-sync skipped on save: %s", save_res.get("msg"))
            return False

        logger.info("Doo AI models auto-synced (%d gateway models)", len(fetched))
        return True
    except Exception as exc:
        logger.warning("Doo AI models auto-sync error: %s", exc)
        return False
    finally:
        if owns_client:
            await client.aclose()
        try:
            await redis_manager.delete_cache(_LOCK_KEY)
        except Exception:
            pass


async def run_sync_loop(redis_manager: Any) -> None:
    """后台定时同步循环：延迟启动后周期唤醒，由 Redis 冷却和锁保证全局每 30 分钟同步一次。"""
    try:
        await asyncio.sleep(INITIAL_DELAY_SECONDS)
        while True:
            await sync_once(redis_manager)
            await asyncio.sleep(TICK_SECONDS)
    except asyncio.CancelledError:
        raise
