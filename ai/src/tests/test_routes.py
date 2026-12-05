# tests/test_routes.py
"""管理接口与内部接口都要鉴权；旧的聊天入口不再存在。不需要 Redis。"""

import pytest
from fastapi.testclient import TestClient

from main import app

client = TestClient(app)


@pytest.mark.parametrize("method,path", [
    ("GET", "/skills"), ("GET", "/gateway/overview"),
    ("POST", "/gateway/checkout-link"), ("POST", "/threads/reset"),
])
def test_requires_auth(method, path):
    assert client.request(method, path).status_code == 401


def test_old_chat_chain_is_gone():
    paths = app.openapi()["paths"]
    assert "/chat" not in paths
    assert not any(path.startswith("/stream/") for path in paths)
    assert "/invoke/auth" in paths


def test_office_ai_bridge_assets():
    r_cfg = client.get("/assets/office-ai-bridge/config.json")
    assert r_cfg.status_code == 200
    assert r_cfg.json()["guid"] == "asc.{D007A5C0-A1B2-4C3D-8E9F-D007A5C0A101}"

    r_js = client.get("/assets/office-ai-bridge/bridge.js")
    assert r_js.status_code == 200

    r_png = client.get("/assets/office-ai-bridge/icons/dark/ai@2x.png")
    assert r_png.status_code == 200
    assert r_png.headers["content-type"].startswith("image/png")

    r_miss = client.get("/assets/office-ai-bridge/missing.js")
    assert r_miss.status_code == 404

    r_trav = client.get("/assets/office-ai-bridge/..%2Fswagger.yaml")
    assert r_trav.status_code in (403, 404)
