# tests/test_routes.py
"""管理接口与内部接口都要鉴权；旧的聊天入口不再存在。不需要 Redis。"""

import pytest
from fastapi.testclient import TestClient

from main import app

client = TestClient(app)


@pytest.mark.parametrize("method,path", [
    ("GET", "/skills"), ("GET", "/usage"), ("GET", "/gateway/overview"),
    ("POST", "/gateway/checkout-link"), ("POST", "/threads/reset"),
])
def test_requires_auth(method, path):
    assert client.request(method, path).status_code == 401


def test_old_chat_chain_is_gone():
    paths = app.openapi()["paths"]
    assert "/chat" not in paths
    assert not any(path.startswith("/stream/") for path in paths)
    assert "/invoke/auth" in paths
