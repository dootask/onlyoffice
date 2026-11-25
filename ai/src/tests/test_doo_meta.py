# tests/test_doo_meta.py
"""doo meta 命令表：失败记错误、不缓存、隔一段时间重试；拿不到时只读运行如实说明。不需要 Redis。"""

import asyncio
import logging
import stat

import pytest

from engine import doo
from engine.doo import META_UNAVAILABLE_NOTE, READ_ONLY_NOTE, DooTool

META_OK = '{"ok":true,"data":{"commands":[{"command":"task view","short":"任务详情","risk":"read"},{"command":"task delete","short":"删除任务","risk":"danger"}]}}'


@pytest.fixture
def fake_doo(tmp_path, monkeypatch):
    """假 doo：每次执行记一行日志，按 mode 文件决定 meta 的表现。"""
    log = tmp_path / "calls.log"
    mode = tmp_path / "mode"
    bin_ = tmp_path / "doo"
    bin_.write_text(f"""#!/bin/sh
echo "$@" >> {log}
case "$(cat {mode})" in
  ok) echo '{META_OK}' ;;
  old) echo 'doo: unknown command "meta" for "doo"' >&2; exit 1 ;;
esac
""")
    bin_.chmod(bin_.stat().st_mode | stat.S_IEXEC)
    monkeypatch.setattr(doo, "DOO_BIN", str(bin_))
    monkeypatch.setattr(doo, "_meta", None)
    monkeypatch.setattr(doo, "_meta_failed_at", 0.0)

    def set_mode(value):
        mode.write_text(value)

    def calls():
        return log.read_text().splitlines() if log.exists() else []

    return set_mode, calls


def test_old_doo_logs_error_and_is_not_cached(fake_doo, caplog):
    set_mode, calls = fake_doo
    set_mode("old")
    with caplog.at_level(logging.ERROR, logger="ai"):
        assert asyncio.run(doo.load_meta()) == {}
    assert doo._meta is None
    assert any("doo meta 加载失败" in r.message and "unknown command" in r.message for r in caplog.records)

    # 重试间隔内不再执行
    assert asyncio.run(doo.load_meta()) == {}
    assert len(calls()) == 1


def test_recovers_after_retry_interval(fake_doo, monkeypatch):
    set_mode, calls = fake_doo
    set_mode("old")
    asyncio.run(doo.load_meta())

    set_mode("ok")
    monkeypatch.setattr(doo, "_meta_failed_at", doo._meta_failed_at - doo.META_RETRY - 1)
    table = asyncio.run(doo.load_meta())
    assert table["task view"] == {"risk": "read", "title": "任务详情"}
    assert doo._meta is table and doo._meta_failed_at == 0.0

    # 成功后缓存，不再执行
    asyncio.run(doo.load_meta())
    assert len(calls()) == 2


def test_read_only_without_meta_says_system_problem(monkeypatch):
    async def load_meta():
        return {}

    calls = []

    async def call(self, argv):
        calls.append(argv)
        return 0, {"ok": True, "data": {}}, "{}"

    monkeypatch.setattr(doo, "load_meta", load_meta)
    monkeypatch.setattr(DooTool, "_call", call)
    text, _ = asyncio.run(DooTool(read_only=True)._arun(["task", "view", "5"]))
    assert text[0]["text"] == META_UNAVAILABLE_NOTE and READ_ONLY_NOTE not in text[0]["text"]
    assert not calls

    # 看帮助不受影响
    asyncio.run(DooTool(read_only=True)._arun(["task", "--help"]))
    assert calls == [["task", "--help", "--json"]]


def test_read_only_with_meta_runs_queries(fake_doo):
    set_mode, _ = fake_doo
    set_mode("ok")
    tool = DooTool(read_only=True)
    text, _ = asyncio.run(tool._arun(["task", "delete", "5"]))
    assert READ_ONLY_NOTE in text[0]["text"]
    path, _, risk = doo.describe(["task", "view", "5"], asyncio.run(doo.load_meta()))
    assert (path, risk) == ("task view", "read")
