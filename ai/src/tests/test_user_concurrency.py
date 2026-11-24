"""每人并发上限：同一瞬间到达的请求也只放行上限个。"""
import asyncio

import pytest

from engine import store as st


class FakeZsetRedis:
    """只实现名额用到的有序集合命令；每个命令都让出一次，模拟请求交错"""

    def __init__(self):
        self.sets = {}

    async def zremrangebyscore(self, key, low, high):
        await asyncio.sleep(0)
        items = self.sets.get(key, {})
        for member in [m for m, score in items.items() if low <= score <= high]:
            del items[member]

    async def zadd(self, key, mapping, nx=False):
        await asyncio.sleep(0)
        items = self.sets.setdefault(key, {})
        for member, score in mapping.items():
            if not (nx and member in items):
                items[member] = score

    async def expire(self, key, seconds):
        await asyncio.sleep(0)

    async def zrank(self, key, member):
        await asyncio.sleep(0)
        items = self.sets.get(key, {})
        if member not in items:
            return None
        return sorted(items, key=lambda m: (items[m], m)).index(member)

    async def zrem(self, key, member):
        await asyncio.sleep(0)
        self.sets.get(key, {}).pop(member, None)


@pytest.mark.asyncio
async def test_simultaneous_reserves_respect_limit():
    rs = st.RunStore(FakeZsetRedis())
    results = await asyncio.gather(*(rs.user_reserve(1, f"run_{i}") for i in range(st.USER_CONCURRENCY + 2)))
    assert sum(results) == st.USER_CONCURRENCY
    assert len(rs.client.sets[rs._user_key(1)]) == st.USER_CONCURRENCY


@pytest.mark.asyncio
async def test_release_frees_a_slot_and_hold_keeps_reserved():
    rs = st.RunStore(FakeZsetRedis())
    for i in range(st.USER_CONCURRENCY):
        assert await rs.user_reserve(1, f"run_{i}")
    assert not await rs.user_reserve(1, "run_extra")
    await rs.user_hold(1, "run_0")  # 开始执行不重复占
    assert len(rs.client.sets[rs._user_key(1)]) == st.USER_CONCURRENCY
    await rs.user_release(1, "run_0")
    assert await rs.user_reserve(1, "run_extra")
    assert await rs.user_reserve(2, "run_other")  # 各人分开算
