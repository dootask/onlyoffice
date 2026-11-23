"""Doo AI 额度：从网关响应头里取剩余额度，随运行回调交给主程序判断要不要提醒管理员。

网关头里是本次扣费前的余量；402 表示额度已用完。所有 Doo AI 模型共用一个 httpx 客户端，
响应钩子把额度写进当前运行的收集器（ContextVar），运行之外的调用不收集。
"""
import contextvars
from typing import Any, Dict, Optional

import openai

QUOTA_EXHAUSTED_MSG = "Doo AI 额度已用完，请联系管理员购买额度"

_sink: contextvars.ContextVar[Optional[Dict[str, Any]]] = contextvars.ContextVar("dooai_quota", default=None)
_client: Optional[openai.DefaultAsyncHttpxClient] = None


def parse(headers, status: int) -> Optional[Dict[str, Any]]:
    """响应头 → {remaining, bucket, reset_at, exhausted}；没有额度信息时为 None。"""
    remaining = headers.get("x-dooai-quota-remaining")
    exhausted = status == 402
    try:
        value = float(remaining) if remaining is not None else None
    except ValueError:
        value = None
    if value is None and not exhausted:
        return None
    return {
        "remaining": value,
        "bucket": headers.get("x-dooai-quota-bucket") or "",
        "reset_at": headers.get("x-dooai-quota-reset-at") or "",
        "exhausted": exhausted,
    }


async def _on_response(response) -> None:
    sink = _sink.get()
    if sink is None:
        return
    quota = parse(response.headers, response.status_code)
    if quota is not None:
        sink["quota"] = quota


def http_client() -> openai.DefaultAsyncHttpxClient:
    """Doo AI 模型共用的异步客户端（带额度钩子）。"""
    global _client
    if _client is None:
        _client = openai.DefaultAsyncHttpxClient(event_hooks={"response": [_on_response]})
    return _client


def collect(sink: Dict[str, Any]) -> None:
    """当前任务里的 Doo AI 响应把额度写进 sink["quota"]（保留最后一次）。"""
    _sink.set(sink)
