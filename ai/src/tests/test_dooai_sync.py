import json
import pytest
import httpx

from helper import dooai_sync


class FakeRedis:
    def __init__(self):
        self.store = {}

    async def set_cache(self, key, value, nx=False, ex=None):
        if nx and key in self.store:
            return False
        self.store[key] = value
        return True

    async def get_cache(self, key):
        return self.store.get(key, "")

    async def delete_cache(self, key):
        self.store.pop(key, None)


def test_merge_models_adds_removes_and_preserves_local_preferences():
    setting = {
        "dooai_models": json.dumps([
            {"id": "model-b", "name": "自定义 B", "thinking": "high"},
            {"id": "model-old", "name": "已下架", "thinking": "low"},
            {"id": "model-a", "name": "model-a", "thinking": "medium", "hidden": True},
        ], ensure_ascii=False),
        "dooai_model": "model-old",
    }
    updates = dooai_sync.merge_models(setting, [
        {"id": "model-a", "display_name": "Model A 官方名"},
        {"id": "model-b", "display_name": "Model B 官方名"},
        {"id": "model-c", "display_name": "Model C 新模型"},
    ])
    assert updates["dooai_model"] == "model-b"
    assert json.loads(updates["dooai_models"]) == [
        {"id": "model-b", "name": "自定义 B", "thinking": "high"},
        {"id": "model-a", "name": "Model A 官方名", "thinking": "medium", "hidden": True},
        {"id": "model-c", "name": "Model C 新模型", "thinking": "off"},
    ]


def test_merge_models_ignores_empty_gateway_list():
    setting = {
        "dooai_models": json.dumps([{"id": "model-a", "name": "A", "thinking": "off"}]),
        "dooai_model": "model-a",
    }
    assert dooai_sync.merge_models(setting, []) == {}


def test_merge_models_no_change_returns_empty():
    setting = {
        "dooai_models": json.dumps([
            {"id": "model-a", "name": "A", "thinking": "low"},
            {"id": "model-b", "name": "B", "thinking": "off", "hidden": True},
        ]),
        "dooai_model": "model-a",
    }
    assert dooai_sync.merge_models(setting, [
        {"id": "model-b", "display_name": "B"},
        {"id": "model-a", "display_name": "A"},
    ]) == {}


def test_merge_models_heals_hidden_default_and_legacy_format():
    setting = {
        "dooai_models": "model-a|自定义A\nmodel-old|下架",
        "dooai_model": "model-old",
    }
    updates = dooai_sync.merge_models(setting, [
        {"id": "model-a", "display_name": "Model A"},
        {"id": "model-b", "display_name": "Model B"},
    ])
    assert updates["dooai_model"] == "model-a"
    assert json.loads(updates["dooai_models"]) == [
        {"id": "model-a", "name": "自定义A", "thinking": "off"},
        {"id": "model-b", "name": "Model B", "thinking": "off"},
    ]


@pytest.mark.asyncio
async def test_sync_once_full_flow_and_cooldown(monkeypatch):
    monkeypatch.setenv("DOOTASK_APP_ID", "ai")
    monkeypatch.setenv("APP_SECRET", "sec-123")
    monkeypatch.setattr(dooai_sync, "_cached_token", ("", 0.0))

    saved_payloads = []
    current_setting = {
        "dooai_key": "gw-key",
        "dooai_base_url": "https://gw.example/v1",
        "dooai_models": json.dumps([{"id": "old-model", "name": "Old", "thinking": "off"}]),
        "dooai_model": "old-model",
    }

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/apps/service_token":
            body = json.loads(request.content)
            assert body == {"appid": "ai", "secret": "sec-123"}
            return httpx.Response(200, json={"ret": 1, "data": {"token": "dts_abc", "expires_in": 7200}})
        if request.url.path == "/api/system/setting/aibot":
            assert request.headers.get("Authorization") == "Bearer dts_abc"
            if request.method == "GET":
                return httpx.Response(200, json={"ret": 1, "data": dict(current_setting)})
            payload = json.loads(request.content)
            saved_payloads.append(payload)
            current_setting.update({k: v for k, v in payload.items() if k.startswith("dooai_")})
            return httpx.Response(200, json={"ret": 1, "data": dict(current_setting)})
        if str(request.url) == "https://gw.example/v1/models":
            assert request.headers.get("Authorization") == "Bearer gw-key"
            return httpx.Response(200, json={"data": [{"id": "new-model", "display_name": "New Model"}]})
        raise AssertionError(f"Unexpected request: {request.method} {request.url}")

    redis = FakeRedis()
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        # 首次同步成功写入
        assert await dooai_sync.sync_once(redis, client=client) is True
        assert len(saved_payloads) == 1
        assert saved_payloads[0]["dooai_model"] == "new-model"
        assert json.loads(saved_payloads[0]["dooai_models"]) == [
            {"id": "new-model", "name": "New Model", "thinking": "off"}
        ]
        # 冷却期内直接跳过
        assert await dooai_sync.sync_once(redis, client=client) is False
        assert len(saved_payloads) == 1


@pytest.mark.asyncio
async def test_sync_once_skips_when_gateway_fails(monkeypatch):
    monkeypatch.setenv("DOOTASK_APP_ID", "ai")
    monkeypatch.setenv("APP_SECRET", "sec-123")
    monkeypatch.setattr(dooai_sync, "_cached_token", ("", 0.0))

    saved = False

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal saved
        if request.url.path == "/api/apps/service_token":
            return httpx.Response(200, json={"ret": 1, "data": {"token": "dts_abc", "expires_in": 7200}})
        if request.url.path == "/api/system/setting/aibot":
            if request.method == "POST":
                saved = True
            return httpx.Response(200, json={"ret": 1, "data": {
                "dooai_key": "gw-key",
                "dooai_base_url": "https://gw.example/v1",
                "dooai_models": json.dumps([{"id": "keep-me", "name": "Keep", "thinking": "off"}]),
                "dooai_model": "keep-me",
            }})
        if str(request.url) == "https://gw.example/v1/models":
            return httpx.Response(502, text="bad gateway")
        raise AssertionError(f"Unexpected: {request.url}")

    redis = FakeRedis()
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        assert await dooai_sync.sync_once(redis, client=client) is False
    assert saved is False


@pytest.mark.asyncio
async def test_sync_once_skips_without_credentials(monkeypatch):
    monkeypatch.delenv("DOOTASK_APP_ID", raising=False)
    monkeypatch.delenv("APP_ID", raising=False)
    monkeypatch.delenv("APP_SECRET", raising=False)
    redis = FakeRedis()
    assert await dooai_sync.sync_once(redis) is False
