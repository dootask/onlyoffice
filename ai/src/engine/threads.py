"""会话线程的代：重置只切到新一代，旧一代延后删除。

不能在重置时直接删检查点：还在运行或等待确认的 Run 会继续往里写，留下只有 has_writes 的残缺检查点，
检查点库沿父链读到它时会原地循环，这个线程从此卡死。
"""

import time

from langgraph.checkpoint.base import BaseCheckpointSaver

_GEN = "dootask_ai:thread:gen:"
_RETIRED = "dootask_ai:threads:retired"
RETIRE_AFTER = 7200  # 与用户令牌的有效期一致，过了就不会再有 Run 用到旧一代


def _key(thread_id: str, gen: int) -> str:
    return f"{thread_id}#{gen}" if gen else thread_id


async def current(client, thread_id: str) -> str:
    """这个会话现在该读写的检查点线程。"""
    return _key(thread_id, int(await client.get(f"{_GEN}{thread_id}") or 0))


async def reset(client, thread_id: str) -> str:
    """换到新一代并返回它；旧一代排队等删除。"""
    gen = int(await client.incr(f"{_GEN}{thread_id}"))
    await client.zadd(_RETIRED, {_key(thread_id, gen - 1): time.time() + RETIRE_AFTER})
    return _key(thread_id, gen)


async def sweep(client, checkpointer: BaseCheckpointSaver) -> None:
    for key in await client.zrangebyscore(_RETIRED, 0, time.time(), start=0, num=100):
        await checkpointer.adelete_thread(key)
        await client.zrem(_RETIRED, key)
