"""运行用量：每个 Run 结束时记一次，按天按员工、成员汇总。

明细不留，只存近 30 天要用的日汇总；不带员工的运行（浮窗、嵌入式生成）记在员工 0 名下。
"""

import logging
import time
from typing import Any, Dict

logger = logging.getLogger("ai")

PREFIX = "dootask_ai:usage:"
DAYS = 30
KEEP = (DAYS + 5) * 86400


def _day(ts: float) -> str:
    return time.strftime("%Y%m%d", time.localtime(ts))


async def record(client, run: Dict[str, Any]) -> None:
    """同一个 Run 只记一次。记账失败不影响运行本身。"""
    try:
        if not await client.set(f"{PREFIX}run:{run['id']}", "1", ex=2 * 86400, nx=True):
            return
        payload = run.get("payload") or {}
        usage = run.get("usage") or {}
        tokens = int(usage.get("input_tokens") or 0) + int(usage.get("output_tokens") or 0)
        owners = ["total", f"employee:{int((payload.get('employee') or {}).get('userid') or 0)}"]
        userid = str((payload.get("user") or {}).get("userid") or "")
        if userid.isdigit():  # /invoke 只有令牌摘要，没有成员 ID
            owners.append(f"user:{userid}")
        key = PREFIX + _day(time.time())
        pipe = client.pipeline()
        for owner in owners:
            pipe.hincrby(key, f"{owner}:runs", 1)
            pipe.hincrby(key, f"{owner}:tokens", tokens)
        pipe.expire(key, KEEP)
        await pipe.execute()
    except Exception as e:  # noqa: BLE001
        logger.warning("run %s 记录用量失败：%s", run.get("id"), e)


async def summary(client) -> Dict[str, Any]:
    now = time.time()
    pipe = client.pipeline()
    for i in range(DAYS):
        pipe.hgetall(PREFIX + _day(now - i * 86400))
    totals: Dict[str, int] = {}
    for day in await pipe.execute():
        for name, value in (day or {}).items():
            name = name.decode() if isinstance(name, bytes) else name
            totals[name] = totals.get(name, 0) + int(value)

    def ranking(kind: str):
        rows = [
            {"userid": int(name.split(":")[1]), "runs": runs, "tokens": totals.get(name[:-len("runs")] + "tokens", 0)}
            for name, runs in totals.items() if name.startswith(f"{kind}:") and name.endswith(":runs")
        ]
        return sorted(rows, key=lambda row: (-row["runs"], row["userid"]))

    users = ranking("user")
    return {
        "days": DAYS,
        "runs": totals.get("total:runs", 0),
        "tokens": totals.get("total:tokens", 0),
        "members": len(users),
        "employees": ranking("employee"),
        "users": users,
    }
