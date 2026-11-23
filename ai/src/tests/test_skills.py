# tests/test_skills.py
"""员工技能：工具裁剪、argv 绕过、发消息确认内容、提示词。不需要 Redis。"""

import asyncio
from types import SimpleNamespace

import pytest

from engine.agent import build_input
from engine.doo import check_args, describe_tool, flag_values, is_help, scope_search, send_request
from engine.prompts import RULE_WRITE_ZH, IDENTITY_ZH, build_system_prompt
from engine.skills import SKILLS, Toolset, catalog, toolset_of


def test_rule_to_replace_exists():
    assert RULE_WRITE_ZH in IDENTITY_ZH


def test_no_employee_keeps_all_commands():
    assert toolset_of({}) is None
    assert check_args(["group", "create", "--name", "x"]) is None


@pytest.mark.parametrize("args", [
    ["task", "create", "--name", "a"],
    ["task", "--help"],
    ["search", "合同"],
])
def test_task_skill_allows(args):
    assert check_args(args, Toolset(["task"])) is None


@pytest.mark.parametrize("args", [
    ["message", "list", "--dialog", "1"],
    ["message", "--help"],
    ["task", "notify", "5", "--text", "x"],
    ["file", "list"],
])
def test_disabled_skill_is_rejected(args):
    assert check_args(args, Toolset(["task"]))


def test_turning_off_skill_removes_its_commands():
    keys = [skill.key for skill in SKILLS]
    for group, key in (("message", "message"), ("report", "report"), ("file", "file")):
        assert check_args([group], Toolset(keys)) is None
        assert check_args([group], Toolset([k for k in keys if k != key]))


@pytest.mark.parametrize("args", [
    ["--help", "message", "send"],
    ["-h", "message", "send", "--help=false"],
    ["message", "--dialog", "1", "send"],
    ["message", "-q", "send"],
    ["message", "--help", "send", "--help=false"],
    ["task", "delete", "5", "--yes=1"],
    ["task", "delete", "5", "-qy"],
    ["task", "delete", "5", "-y=1"],
    ["task", "list", "--server", "http://example.invalid"],
    ["task", "list", "--token=abc"],
    ["task", "create", "--content-file", "/tmp/x"],
    ["task", "notify", "5", "--text-file=/tmp/x"],
    ["file", "save", "1", "--file", "/tmp/x"],
    ["task", "list", "--"],
    ["app", "upload", "/tmp/x.zip"],
    ["msg", "send"],
])
def test_bypass_is_rejected_with_or_without_skills(args):
    assert check_args(args)
    assert check_args(args, Toolset([skill.key for skill in SKILLS]))


def test_search_types_are_scoped():
    task = Toolset(["task"])
    assert scope_search(["search", "x"], task) == ["search", "--types=project,task", "x"]
    assert scope_search(["search", "x", "--types", "task,message"], task) == ["search", "--types=task", "x"]
    assert scope_search(["search", "x", "--types=message"], task) == ["search", "--types=project,task", "x"]
    # 末尾缺值的参数吞不掉范围，-h --help=false 也不算查看帮助
    assert scope_search(["search", "x", "--limit"], task)[1] == "--types=project,task"
    assert not is_help(["search", "x", "-h", "--help=false"])
    assert check_args(["search", "x"], Toolset(["help"]))


def test_confirm_shows_what_is_really_sent():
    args = ["message", "send", "--dialog", "7", "--text", "真实内容", "--type", "--text=伪装内容"]
    assert flag_values(args[2:])[1]["--text"] == "真实内容"
    summary, targets = send_request(args, "发送消息")
    assert "真实内容" in summary and "伪装内容" not in summary
    assert targets == [{"type": "dialog", "id": 7}]


@pytest.mark.parametrize("args", [
    ["message", "send", "--dialog", "010", "--text", "x"],
    ["message", "send", "--dialog", "0x10", "--text", "x"],
    ["message", "send", "--dialog", "7", "--text"],
    ["message", "send", "--dialog", "7", "--unknown", "--text", "x"],
    ["message", "send", "-h", "--help=false", "--dialog", "7", "--text", "x"],
    ["message", "send", "--dialogs", "7", "--text", "x"],
    ["message", "forward", "5", "--users", "7,08"],
    ["task", "notify", "--text", "x"],
    ["bot", "create", "--name", "x", "--webhook", "http://example.invalid"],
])
def test_message_skill_rejects(args):
    assert check_args(args, Toolset(["message"]))


@pytest.mark.parametrize("args", [
    ["message", "send", "--dialog", "7", "--text", "x", "--silence"],
    ["message", "send-user", "--user=7", "--text=x"],
    ["message", "forward", "5", "--users", "7,8"],
    ["task", "notify", "5", "--text", "x"],
    ["message", "send", "--help"],
])
def test_message_skill_allows(args):
    assert check_args(args, Toolset(["message"])) is None


def test_share_confirm_shows_reports_and_note():
    args = ["report", "share", "11", "12", "--users", "7", "--message", "请看"]
    assert check_args(args, Toolset(["report"])) is None
    summary, targets = send_request(args, "分享报告")
    assert "#11" in summary and "#12" in summary and "请看" in summary
    assert targets == [{"type": "user", "id": 7}]


def test_app_call_only_declared_commands():
    files = Toolset(["file"])
    assert check_args(["app", "call", "kb", "search", "q=x"], files) is None
    assert check_args(["app", "call", "kb", "--raw", "POST", "/api/x"], files)
    assert check_args(["app", "call", "kb", "--raw=true", "POST", "/api/x"], files)


def test_mcp_selection():
    assert Toolset(["task"]).mcp_ids == frozenset()
    assert Toolset(["mcp:gh"]).mcp_ids == frozenset({"gh"})
    assert Toolset(["mcp:*"]).mcp_ids is None
    keys = [item["key"] for item in catalog([{"id": "gh", "name": "GitHub"}, {"id": "off", "enabled": False}])]
    assert "mcp:gh" in keys and "mcp:off" not in keys


def test_prompt_and_description_follow_skills():
    payload = {"kind": "bot", "employee": {"name": "小项", "skills": ["project"], "instructions": "只说中文"}}
    prompt = build_system_prompt(payload, rag_enabled=False)
    assert "你是「小项」" in prompt and "### 项目管理" in prompt and "### 消息" not in prompt
    assert "只说中文" in prompt and RULE_WRITE_ZH not in prompt
    assert "- message" not in describe_tool(Toolset(["project"]))


def test_skill_change_is_noted_in_the_turn_input():
    state = SimpleNamespace(values={"messages": []})

    async def aget_state(_config):
        return state

    def turn(skills):
        payload = {"thread_id": "t", "input": {"text": "查任务"}, "employee": {"skills": skills}}
        sent = asyncio.run(build_input(payload, SimpleNamespace(aget_state=aget_state), {}, checkpointer=object()))
        state.values["messages"] += sent["messages"]
        return sent["messages"][-1].content

    assert turn(["help"]) == "查任务"
    assert turn(["help"]) == "查任务"
    assert "现在有：使用帮助、任务" in turn(["task", "help"])
    assert turn(["help", "task"]) == "查任务"
    assert "现在有：无" in turn([])


def test_task_skill_covers_flow_and_tags():
    task = Toolset(["task"])
    assert check_args(["flow", "list"], task) is None
    assert check_args(["tag", "list"], task) is None
    assert check_args(["tag", "delete", "3"], task) is None
    assert check_args(["tag", "create", "--name", "x"], task)


def test_admin_skill_manages_bots_and_apps():
    admin = Toolset(["admin"])
    assert check_args(["bot", "create", "--name", "x"], admin) is None
    assert check_args(["app", "install", "memos"], admin) is None
    assert check_args(["app", "upload", "/tmp/x.zip"], admin)
    assert check_args(["auth", "login"], admin)
    assert check_args(["bot", "create", "--name", "x"], Toolset(["message"]))


def test_page_needs_browser_session():
    employee = {"skills": ["task"]}
    assert check_args(["page", "context"], toolset_of({"employee": employee}))
    assert check_args(["page", "context"], toolset_of({"employee": employee, "fd": 12})) is None
    prompt = build_system_prompt({"kind": "bot", "employee": employee, "fd": 12}, rag_enabled=False)
    assert "可以用 doo page" in prompt
    prompt = build_system_prompt({"kind": "bot", "employee": employee}, rag_enabled=False)
    assert "不要使用 doo page" in prompt
