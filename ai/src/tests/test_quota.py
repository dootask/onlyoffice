"""Doo AI 额度头解析、收集器、模型实例挂钩子。"""
import asyncio

import httpx
import pytest

import helper.utils as utils
from helper import quota


def test_parse_reads_headers():
    headers = httpx.Headers({"X-DooAI-Quota-Remaining": "0.15", "X-DooAI-Quota-Bucket": "weekly",
                             "X-DooAI-Quota-Reset-At": "2026-11-30T00:00:00Z"})
    assert quota.parse(headers, 200) == {"remaining": 0.15, "bucket": "weekly",
                                         "reset_at": "2026-11-30T00:00:00Z", "exhausted": False}


def test_parse_without_quota_is_none():
    assert quota.parse(httpx.Headers({}), 200) is None


def test_parse_402_is_exhausted():
    result = quota.parse(httpx.Headers({}), 402)
    assert result["exhausted"] is True and result["remaining"] is None


@pytest.mark.asyncio
async def test_hook_writes_only_into_collecting_task():
    response = httpx.Response(200, headers={"X-DooAI-Quota-Remaining": "0.5"})
    sink = {}

    async def run():
        quota.collect(sink)
        await quota._on_response(response)

    await asyncio.create_task(run())
    assert sink["quota"]["remaining"] == 0.5

    other = {}
    await asyncio.create_task(quota._on_response(response))
    assert other == {}


class _Capture:
    def __init__(self, **kwargs):
        self.kwargs = kwargs


def test_dooai_model_uses_shared_client(monkeypatch):
    monkeypatch.setattr(utils, "ReasoningCompatibleChatOpenAI", _Capture)
    cfg = utils.get_model_instance("dooai", "m", "key", base_url="https://x/v1").kwargs
    assert cfg["http_async_client"] is quota.http_client()
    cfg = utils.get_model_instance("dooai", "m", "key", base_url="https://x/v1", agency="http://p:1").kwargs
    assert "http_async_client" not in cfg
