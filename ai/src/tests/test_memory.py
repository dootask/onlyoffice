# tests/test_memory.py
"""关注与记忆：只在私聊给 remember 工具、调主程序记下后推卡片、记忆和关注写进提示词、简报带上关注。不需要 Redis。"""

import asyncio

import httpx

from engine import memory
from engine.agent import _tools
from engine.memory import RememberTool
from engine.proactive import input_text, scene_prompt
from engine.prompts import build_system_prompt

BASE = {"thread_id": "bot:1", "model": {"type": "openai", "name": "gpt"}, "user": {"userid": 1, "token": "t"},
        "employee": {"userid": 9, "name": "AI 助手", "preset": "assistant", "skills": ["task"]}}


def test_remember_only_in_private_chat():
    private = {**BASE, "kind": "bot", "memory": []}
    tools = asyncio.run(_tools(private, False))
    remember = [t for t in tools if isinstance(t, RememberTool)]
    assert len(remember) == 1 and remember[0].employee == 9 and remember[0].token == "t"
    # 群里主程序不带 memory；主动消息、任务执行只读
    for payload in ({**BASE, "kind": "bot"}, {**BASE, "kind": "proactive", "memory": [],
                                              "proactive": {"key": "morning_brief"}}):
        assert not [t for t in asyncio.run(_tools(payload, False)) if isinstance(t, RememberTool)]


class _Client:
    def __init__(self, response, calls):
        self.response, self.calls = response, calls

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def post(self, url, headers=None, json=None):
        self.calls.append((url, headers, json))
        if isinstance(self.response, Exception):
            raise self.response
        return httpx.Response(200, json=self.response)


def _remember(monkeypatch, response, content="用户的周报习惯用表格写"):
    calls, cards = [], []
    monkeypatch.setattr(memory.httpx, "AsyncClient", lambda **kw: _Client(response, calls))
    monkeypatch.setattr("langgraph.config.get_stream_writer", lambda: lambda chunk: cards.append(chunk["dootask_card"]))
    tool = RememberTool(server="http://main/", token="tk", employee=9)
    text = asyncio.run(tool._arun(content=content, tool_call_id="call1"))
    return text, calls, cards


def test_remember_saves_and_shows_card(monkeypatch):
    text, calls, cards = _remember(monkeypatch, {"ret": 1, "msg": "已记住", "data": {"id": 5, "content": "用户的周报习惯用表格写"}},
                                   content="  用户的周报习惯\n用表格写 ")
    assert calls == [("http://main/api/memory/add", {"token": "tk"}, {"content": "用户的周报习惯 用表格写", "employee": 9})]
    assert cards == [{"id": "call1", "card": "memory_saved", "title": "", "data": {"id": 5, "content": "用户的周报习惯用表格写"},
                      "fallback": "已记住：用户的周报习惯用表格写"}]
    assert "已记下" in text


def test_remember_reports_failure(monkeypatch):
    text, _, cards = _remember(monkeypatch, {"ret": 0, "msg": "记忆已满100条，请先删除一些", "data": {}})
    assert "记忆已满" in text and not cards
    text, _, cards = _remember(monkeypatch, httpx.ConnectError("down"))
    assert "没记上" in text and not cards
    text, calls, _ = _remember(monkeypatch, {}, content="x" * 201)
    assert "不能超过" in text and not calls


def test_memory_and_focus_in_prompt():
    payload = {**BASE, "kind": "bot", "memory": ["用户的周报习惯用表格写"],
               "focus": {"projects": [{"id": 3, "name": "官网改版"}], "users": [{"userid": 7, "nickname": "小王"}],
                         "goals": ["周五前上线"]}}
    prompt = build_system_prompt(payload, rag_enabled=False)
    assert "- 用户的周报习惯用表格写" in prompt
    assert "官网改版（ID 3）" in prompt and "小王（ID 7）" in prompt and "本周目标：周五前上线" in prompt
    assert "用户的关注" not in build_system_prompt({**payload, "focus": None}, rag_enabled=False)
    assert "记不住" not in prompt


def test_group_chat_says_it_cannot_remember():
    prompt = build_system_prompt({**BASE, "kind": "bot"}, rag_enabled=False)
    assert "到和你的私聊里说" in prompt


def test_brief_carries_focus():
    facts = {"tasks": [{"id": 1, "name": "上线", "focus": True}], "mentions": [], "todos": [], "held": [],
             "focus": {"goals": [], "set_goals": True}}
    text = input_text({"key": "morning_brief", "facts": facts, "now": "2026-11-30 09:00 Monday"})
    assert '"set_goals": true' in text and '"focus": true' in text
    assert "set_goals" in scene_prompt({"proactive": {"key": "morning_brief"}})
