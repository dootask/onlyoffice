"""Run 记录与协调（Redis）。多 worker 安全：状态、锁、取消标记都在 Redis，不依赖进程内存。"""

import json
import secrets
import time
from typing import Any, Dict, List, Optional

PREFIX = "dootask_ai:run:"
RUN_TTL = 86400               # Run 记录保留 24 小时（最终结果以主程序数据库为准）
CONFIRM_TIMEOUT = 600         # 等待确认 10 分钟无响应视为拒绝
RUN_ACTIVE_LIMIT = 600        # 单次 Run 有效运行时长上限（不含等待确认）
USER_CONCURRENCY = 3          # 每人同时运行中的 Run 上限
SEGMENT_LOCK_TTL = RUN_ACTIVE_LIMIT + 120

# 状态
QUEUED = "queued"
RUNNING = "running"
WAITING_CONFIRM = "waiting_confirm"
DONE = "done"
ERROR = "error"
CANCELLED = "cancelled"
TERMINAL = (DONE, ERROR, CANCELLED)

_WAITING_ZSET = "dootask_ai:runs:waiting"


def new_run_id() -> str:
    return "run_" + secrets.token_hex(10)


class RunStore:
    def __init__(self, client):
        self.client = client

    # ---- 记录 ----

    def _key(self, run_id: str) -> str:
        return f"{PREFIX}{run_id}"

    async def create(self, run: Dict[str, Any]) -> Dict[str, Any]:
        now = int(time.time())
        run.setdefault("id", new_run_id())
        run.setdefault("stream_token", secrets.token_urlsafe(24))
        run.update({"status": QUEUED, "created_at": now, "updated_at": now, "active_ms": 0, "parts": []})
        ok = await self.client.set(self._key(run["id"]), json.dumps(run, ensure_ascii=False), ex=RUN_TTL, nx=True)
        if not ok:
            raise ValueError("run_id 已存在")
        return run

    async def get(self, run_id: str) -> Optional[Dict[str, Any]]:
        raw = await self.client.get(self._key(run_id))
        return json.loads(raw) if raw else None

    async def update(self, run_id: str, **fields) -> Optional[Dict[str, Any]]:
        run = await self.get(run_id)
        if run is None:
            return None
        run.update(fields)
        run["updated_at"] = int(time.time())
        await self.client.set(self._key(run_id), json.dumps(run, ensure_ascii=False), ex=RUN_TTL)
        return run

    # ---- 段落锁：同一 Run 同时只有一个执行段（首次运行或某次 resume） ----

    async def acquire(self, run_id: str) -> bool:
        return bool(await self.client.set(f"{self._key(run_id)}:lock", "1", ex=SEGMENT_LOCK_TTL, nx=True))

    async def release(self, run_id: str) -> None:
        await self.client.delete(f"{self._key(run_id)}:lock")

    # ---- 取消标记（任意 worker 可写，执行段所在 worker 轮询） ----

    async def request_cancel(self, run_id: str) -> None:
        await self.client.set(f"{self._key(run_id)}:cancel", "1", ex=RUN_TTL)

    async def cancel_requested(self, run_id: str) -> bool:
        return bool(await self.client.exists(f"{self._key(run_id)}:cancel"))

    # ---- 每人并发 ----

    def _user_key(self, userid: Any) -> str:
        return f"dootask_ai:user:{userid}:active_runs"

    async def user_reserve(self, userid: Any, run_id: str) -> bool:
        """建 Run 时占名额：先登记再看排位，同时到达的请求按登记先后决出，超出的撤回"""
        key = self._user_key(userid)
        now = time.time()
        await self.client.zremrangebyscore(key, 0, now - SEGMENT_LOCK_TTL)  # 清理异常残留
        await self.client.zadd(key, {run_id: now})
        await self.client.expire(key, SEGMENT_LOCK_TTL)
        rank = await self.client.zrank(key, run_id)
        if rank is None or rank >= USER_CONCURRENCY:
            await self.client.zrem(key, run_id)
            return False
        return True

    async def user_hold(self, userid: Any, run_id: str) -> None:
        """执行段开始时占着名额（确认后恢复的段落不再受上限限制，不能卡住已在进行的 Run）"""
        key = self._user_key(userid)
        await self.client.zadd(key, {run_id: time.time()}, nx=True)
        await self.client.expire(key, SEGMENT_LOCK_TTL)

    async def user_release(self, userid: Any, run_id: str) -> None:
        await self.client.zrem(self._user_key(userid), run_id)

    # ---- 等待确认队列（超时扫描） ----

    async def mark_waiting(self, run_id: str, expires_at: int) -> None:
        await self.client.zadd(_WAITING_ZSET, {run_id: expires_at})

    async def unmark_waiting(self, run_id: str) -> None:
        await self.client.zrem(_WAITING_ZSET, run_id)

    async def expired_waiting(self, now: Optional[int] = None) -> List[str]:
        return await self.client.zrangebyscore(_WAITING_ZSET, 0, now or int(time.time()))
