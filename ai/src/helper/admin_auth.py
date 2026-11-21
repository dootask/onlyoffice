"""设置页接口的管理员鉴权。

设置页（模型列表、官方账号、MCP 配置）由 DooTask 以 iframe 窗口打开，请求带 SDK getAppToken()
取得的应用令牌（Authorization: Bearer）。服务端拿令牌反查主程序 users/info，要求 identity 含 admin。
验证结果按令牌缓存 60 秒，避免频繁回查主程序。
"""
import time
from typing import Dict, Tuple

import httpx
from fastapi import Header, HTTPException

from helper.config import MAIN_SERVER_URL

_CACHE_TTL = 60
_CACHE_MAX = 500
_cache: Dict[str, Tuple[bool, float]] = {}


def bearer(authorization: str) -> str:
    if authorization and authorization.startswith("Bearer "):
        return authorization[len("Bearer "):].strip()
    return ""


async def _is_admin(token: str) -> bool:
    hit = _cache.get(token)
    if hit and hit[1] > time.monotonic():
        return hit[0]
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            resp = await client.get(
                f"{MAIN_SERVER_URL.rstrip('/')}/api/users/info",
                headers={"Authorization": f"Bearer {token}"},
            )
        body = resp.json()
    except (httpx.HTTPError, ValueError):
        return False
    if not isinstance(body, dict) or body.get("ret") != 1:
        return False
    identity = (body.get("data") or {}).get("identity") or []
    admin = isinstance(identity, list) and "admin" in identity
    # 缓存有界：避免被伪造令牌撑爆内存
    if len(_cache) >= _CACHE_MAX:
        _cache.clear()
    _cache[token] = (admin, time.monotonic() + _CACHE_TTL)
    return admin


async def require_admin(authorization: str = Header(default="")) -> None:
    """FastAPI 依赖：没带令牌 401，令牌无效或不是管理员 403。"""
    token = bearer(authorization)
    if not token:
        raise HTTPException(status_code=401, detail="unauthorized")
    if not await _is_admin(token):
        raise HTTPException(status_code=403, detail="admin only")
