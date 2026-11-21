import unittest
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException

from helper import admin_auth


class FakeResponse:
    def __init__(self, data):
        self._data = data

    def json(self):
        return self._data


def fake_client(data):
    client = AsyncMock()
    client.__aenter__.return_value = client
    client.get.return_value = FakeResponse(data)
    return client


class RequireAdminTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        admin_auth._cache.clear()

    async def test_missing_token(self):
        with self.assertRaises(HTTPException) as ctx:
            await admin_auth.require_admin("")
        self.assertEqual(ctx.exception.status_code, 401)

    async def test_admin_passes_and_is_cached(self):
        client = fake_client({"ret": 1, "data": {"userid": 1, "identity": ["admin"]}})
        with patch.object(admin_auth.httpx, "AsyncClient", return_value=client):
            await admin_auth.require_admin("Bearer dta_x")
            await admin_auth.require_admin("Bearer dta_x")
        self.assertEqual(client.get.await_count, 1)
        _, kwargs = client.get.call_args
        self.assertEqual(kwargs["headers"], {"Authorization": "Bearer dta_x"})

    async def test_non_admin_and_invalid_token(self):
        for data in ({"ret": 1, "data": {"userid": 2, "identity": []}}, {"ret": -1, "msg": "invalid"}):
            admin_auth._cache.clear()
            with patch.object(admin_auth.httpx, "AsyncClient", return_value=fake_client(data)):
                with self.assertRaises(HTTPException) as ctx:
                    await admin_auth.require_admin("Bearer dta_y")
            self.assertEqual(ctx.exception.status_code, 403)


if __name__ == "__main__":
    unittest.main()
