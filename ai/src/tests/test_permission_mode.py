# tests/test_permission_mode.py
"""成员选的权限模式（只读 / 自动 / 完全允许）：命令放行、确认、应用指令按接口方法区分读写。不需要 Redis。"""

import asyncio

import pytest

from engine import doo
from engine.api import normalize_payload
from engine.doo import DooTool, app_call_target, describe_tool
from engine.prompts import RULE_WRITE_FULL_ZH, RULE_WRITE_RO_ZH, build_system_prompt
from engine.skills import Toolset

META = {
    "task list": {"risk": "read", "title": "任务列表"},
    "task update": {"risk": "write", "title": "修改任务"},
    "task delete": {"risk": "danger", "title": "删除任务"},
    "message send": {"risk": "write", "title": "发送消息"},
    "app call": {"risk": "write", "title": "调用应用指令"},
}
# 假应用：list 是 GET，create 是 POST
SPEC = {"list": {"method": "GET", "path": "/api/items"}, "create": {"method": "POST", "path": "/api/items"}}


@pytest.fixture
def run(monkeypatch):
    """按模式执行一条命令，返回 (给模型的文字, 实际执行的 argv 列表, 弹过的确认)。"""
    async def load_meta():
        return META
    monkeypatch.setattr(doo, "load_meta", load_meta)

    def go(args, mode="auto", toolset=None, decision=True):
        calls, confirms = [], []

        async def call(self, argv):
            calls.append(argv)
            if argv[:2] == ["app", "call"] and "--describe" in argv:
                found = SPEC.get(argv[3])
                return 0, ({"ok": True, "data": found} if found else {"ok": False, "code": "not_found"}), ""
            if argv[:2] == ["task", "delete"] and "--yes" not in argv:
                return 4, {"ok": False, "code": "needs_confirm", "confirm": {"summary": "删除任务 #5"}}, ""
            return 0, {"ok": True, "data": {}}, "{}"

        def confirm(self, artifact, request):
            confirms.append(request)
            return decision, "" if decision else "用户拒绝了该操作"

        monkeypatch.setattr(DooTool, "_call", call)
        monkeypatch.setattr(DooTool, "_confirm", confirm)
        tool = DooTool(mode=mode, read_only=mode == "ro", toolset=toolset)
        content, _ = asyncio.run(tool._arun(args, tool_call_id="c1"))
        executed = [c for c in calls if "--describe" not in c]
        return content[0]["text"], executed, confirms
    return go


def test_app_call_target():
    assert app_call_target(["app", "call", "kb"]) == ("kb", "")
    assert app_call_target(["app", "call", "kb", "create", "--describe"]) == ("kb", "")
    assert app_call_target(["app", "call", "kb", "create", "--describe=false", "a=1"]) == ("kb", "create")
    assert app_call_target(["app", "call", "kb", "--arg", "a=1", "create"]) == ("kb", "create")
    assert app_call_target(["app", "call", "--data", "{}", "kb", "create"]) == ("kb", "create")
    assert app_call_target(["app", "call", "kb", "create", "--weird", "x"]) is None
    assert app_call_target(["app", "call"]) is None


def test_read_only_allows_queries_and_get_app_commands(run):
    _, executed, _ = run(["task", "list"], mode="ro")
    assert executed == [["task", "list", "--json"]]
    _, executed, _ = run(["app", "call", "kb", "list"], mode="ro")
    assert executed == [["app", "call", "kb", "list", "--json"]]
    _, executed, _ = run(["app", "call", "kb"], mode="ro")
    assert executed == [["app", "call", "kb", "--json"]]


@pytest.mark.parametrize("args", [
    ["task", "update", "5", "--name", "x"],
    ["task", "delete", "5"],
    ["app", "call", "kb", "create", "name=x"],
    ["app", "call", "kb", "unknown"],  # 查不到方法按修改算
])
def test_read_only_rejects_writes(run, args):
    text, executed, confirms = run(args, mode="ro")
    assert executed == [] and confirms == []
    assert text.startswith("不能使用")


def test_auto_confirms_app_writes_not_reads(run):
    _, executed, confirms = run(["app", "call", "kb", "list"])
    assert confirms == [] and executed == [["app", "call", "kb", "list", "--json"]]

    _, executed, confirms = run(["app", "call", "kb", "create", "name=x"])
    assert len(confirms) == 1
    assert confirms[0]["summary"] == "调用应用「kb」的指令 create（POST /api/items）：name=x"
    assert executed == [["app", "call", "kb", "create", "name=x", "--json"]]

    text, executed, _ = run(["app", "call", "kb", "create", "name=x"], decision=False)
    assert executed == [] and "拒绝" in text


def test_auto_keeps_send_and_danger_confirms(run):
    _, executed, confirms = run(["message", "send", "--dialog", "7", "--text", "hi"], toolset=Toolset(["message"]))
    assert len(confirms) == 1 and executed == [["message", "send", "--dialog", "7", "--text", "hi", "--yes", "--json"]]
    _, executed, confirms = run(["task", "delete", "5"])
    assert len(confirms) == 1 and executed[-1] == ["task", "delete", "5", "--yes", "--json"]


@pytest.mark.parametrize("args", [
    ["message", "send", "--dialog", "7", "--text", "hi"],
    ["task", "delete", "5"],
    ["app", "call", "kb", "create", "name=x"],
])
def test_full_never_confirms(run, args):
    _, executed, confirms = run(args, mode="full", toolset=Toolset(["message", "task", "file"]))
    assert confirms == []
    assert executed == [args + ["--yes", "--json"]]


def test_mode_only_for_member_chats():
    base = {"thread_id": "t", "model": {"type": "openai", "name": "m"}, "user": {"userid": 1, "token": "x"}, "input": {"text": "hi"}}
    assert normalize_payload({**base, "kind": "bot", "mode": "full"})["mode"] == "full"
    assert normalize_payload({**base, "kind": "bot", "mode": "nope"})["mode"] == "auto"
    assert normalize_payload({**base, "kind": "bot"})["mode"] == "auto"
    assert normalize_payload({**base, "kind": "chat", "mode": "ro"})["mode"] == "auto"


def test_prompt_and_description_follow_mode():
    def prompt(mode):
        return build_system_prompt({"kind": "bot", "mode": mode, "employee": {"name": "研发助理", "skills": ["task"]}}, rag_enabled=False)
    assert RULE_WRITE_RO_ZH in prompt("ro")
    assert RULE_WRITE_FULL_ZH in prompt("full")
    assert RULE_WRITE_RO_ZH not in prompt("auto") and RULE_WRITE_FULL_ZH not in prompt("auto")

    assert doo.RO_MODE_NOTE in describe_tool(mode="ro")
    full = describe_tool(mode="full")
    assert doo.FULL_MODE_NOTE in full and doo._CONFIRM_LINE not in full
    assert doo._CONFIRM_LINE in describe_tool()
