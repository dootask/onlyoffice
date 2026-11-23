# tests/test_proactive.py
"""主动消息：输入组装、NOTHING 判断、只读工具、定时事项提议卡、回复时带上主动消息。不需要 Redis。"""

import asyncio
from types import SimpleNamespace

import pytest
from langchain_core.messages import AIMessage, HumanMessage

from engine import doo, proactive
from engine.agent import _tools, build_input
from engine.api import normalize_payload
from engine.cards import ProposeRoutineTool, ShowCardTool, build_routine
from engine.doo import READ_ONLY_NOTE, DooTool, describe_tool
from engine.proactive import input_text, is_nothing
from engine.prompts import build_system_prompt
from engine.runner import result_of

BASE = {"thread_id": "proactive:1:2", "model": {"type": "openai", "name": "gpt"}, "user": {"userid": 1, "token": "t"}}


def proactive_payload(key, facts=None, **extra):
    return {**BASE, "kind": "proactive", "input": {"text": "", "images": []},
            "employee": {"name": "AI 助手", "preset": "assistant", "skills": ["task", "message"]},
            "proactive": {"key": key, "title": "", "prompt": "", "facts": facts, "now": "2026-11-23 09:00 Monday", **extra}}


def test_input_is_built_from_facts():
    facts = {"tasks": [{"id": 7, "name": "上线"}], "mentions": [], "todos": [], "counts": {}}
    body = normalize_payload(proactive_payload("morning_brief", facts))
    assert '"name": "上线"' in body["input"]["text"] and "2026-11-23 09:00" in body["input"]["text"]

    report = {"title": "日报", "content": "<table>…</table>", "sign": "s", "receivers": [3], "done": [{"task": "a"}], "unfinished": []}
    text = input_text(proactive_payload("day_wrap", report)["proactive"])
    assert '"task": "a"' in text and "<table>" not in text and "receivers" not in text

    text = input_text(proactive_payload("custom", None, title="风险巡检", prompt="看看逾期任务")["proactive"])
    assert "风险巡检" in text and "看看逾期任务" in text

    held = input_text(proactive_payload("morning_brief", {**facts, "held": ["跟进我派出的事"]})["proactive"])
    assert '"held": [\n  "跟进我派出的事"' in held

    followup = {"tasks": [{"id": 9, "name": "接口联调", "owners": [{"userid": 3, "nickname": "张三"}], "overdue": True}]}
    text = input_text(proactive_payload("followup", followup)["proactive"])
    assert "要跟进的任务" in text and '"nickname": "张三"' in text


def test_proactive_needs_params():
    with pytest.raises(ValueError):
        normalize_payload({**BASE, "kind": "proactive"})


@pytest.mark.parametrize("text, empty", [("NOTHING", True), (" nothing。", True), ("NOTHING 之外还有话", False), ("今天有 2 个任务", False)])
def test_nothing(text, empty):
    assert is_nothing(text) is empty


def test_result_marks_empty_only_for_finished_proactive_runs():
    def run(kind, status):
        return {"id": "r", "status": status, "payload": {"kind": kind},
                "parts": [{"type": "text", "id": "t", "text": "NOTHING"}]}

    assert result_of(run("proactive", "done"))["empty"] is True
    assert result_of(run("proactive", "error"))["empty"] is False
    assert result_of(run("bot", "done"))["empty"] is False


def test_scene_prompt():
    prompt = build_system_prompt(proactive_payload("weekly_draft"), rag_enabled=False)
    assert "主动消息场景" in prompt and "起草周报总结" in prompt and "NOTHING" in prompt
    assert "跟进用户派给别人的任务" in build_system_prompt(proactive_payload("followup"), rag_enabled=False)
    assert "主动消息场景" not in build_system_prompt({**BASE, "kind": "bot", "employee": {"skills": []}}, rag_enabled=False)


def test_read_only_doo_rejects_writes(monkeypatch):
    meta = {"task list": {"risk": "read", "title": "任务列表"}, "task create": {"risk": "write", "title": "创建任务"}}

    async def load_meta():
        return meta

    calls = []

    async def call(self, argv):
        calls.append(argv)
        return 0, {"ok": True, "data": []}, "[]"

    monkeypatch.setattr(doo, "load_meta", load_meta)
    monkeypatch.setattr(DooTool, "_call", call)
    tool = DooTool(read_only=True)
    text, _ = asyncio.run(tool._arun(["task", "create", "--name", "x"]))
    assert READ_ONLY_NOTE in text[0]["text"] and not calls
    asyncio.run(tool._arun(["task", "list"]))
    assert calls == [["task", "list", "--json"]]
    assert READ_ONLY_NOTE in describe_tool(None, read_only=True)


def test_proactive_tools_are_read_only_and_routine_only_for_assistant():
    tools = asyncio.run(_tools(proactive_payload("morning_brief"), False))
    assert [type(t) for t in tools] == [DooTool] and tools[0].read_only

    bot = {**BASE, "kind": "bot", "employee": {"preset": "assistant", "skills": ["task"]}}
    names = [type(t) for t in asyncio.run(_tools(bot, False))]
    assert ProposeRoutineTool in names and ShowCardTool in names
    other = {**bot, "employee": {"preset": "", "skills": ["task"]}}
    assert ProposeRoutineTool not in [type(t) for t in asyncio.run(_tools(other, False))]


def test_build_routine():
    card = build_routine({"title": "", "prompt": "每周一看看项目风险", "repeat": "weekly", "days": [3, 1, 1, 9], "time": "09:30"}, "c1")
    assert card["card"] == "routine_proposal" and card["id"] == "c1" and card["title"] == ""
    assert card["data"] == {"title": "每周一看看项目风险", "prompt": "每周一看看项目风险", "schedule": {"repeat": "weekly", "days": [1, 3], "time": "09:30"}}
    assert "每周一、三 09:30" in card["fallback"]
    assert build_routine({"title": "t", "prompt": "p", "repeat": "daily", "days": [2], "time": "18:00"}, "c")["data"]["schedule"]["days"] == []

    for bad in ({"prompt": "", "repeat": "daily", "time": "09:00"},
                {"prompt": "p", "repeat": "weekly", "days": [], "time": "09:00"},
                {"prompt": "p", "repeat": "daily", "time": "24:00"},
                {"prompt": "p", "repeat": "monthly", "time": "09:00"},
                {"prompt": "长" * 501, "repeat": "daily", "time": "09:00"}):
        with pytest.raises(ValueError):
            build_routine(bad, "c")


def test_reply_after_proactive_message_carries_it():
    async def turn(previous):
        async def aget_state(_config):
            return SimpleNamespace(values={"messages": previous})

        payload = {"thread_id": "t", "input": {"text": "第一个怎么处理"}, "proactive_context": "**先处理逾期任务**",
                   "history": [{"role": "assistant", "content": "**先处理逾期任务**"}]}
        sent = await build_input(payload, SimpleNamespace(aget_state=aget_state), {}, checkpointer=object())
        return sent["messages"]

    with_checkpoint = asyncio.run(turn([HumanMessage(content="hi"), AIMessage(content="hello")]))
    assert len(with_checkpoint) == 1 and with_checkpoint[0].content.startswith("[你在用户这次提问之前主动发给他的消息")
    assert with_checkpoint[0].content.endswith("第一个怎么处理")

    seeded = asyncio.run(turn([]))
    assert [m.content for m in seeded] == ["**先处理逾期任务**", "第一个怎么处理"]


def test_project_duties_use_group_scene_and_inputs():
    payload = {"proactive": {"key": proactive.PROJECT_ANSWER}}
    prompt = proactive.scene_prompt(payload)
    assert "项目群场景" in prompt and "回答项目群里没人回的问题" in prompt and "主动消息场景" not in prompt
    assert "项目周报" in proactive.scene_prompt({"proactive": {"key": proactive.PROJECT_WEEKLY}})

    text = proactive.input_text({"key": proactive.PROJECT_ANSWER, "title": "官网改版", "project_id": 12, "now": "2026-11-23 10:00 Monday",
                                 "facts": {"asker": "小王", "question": "测试环境账号在哪？"}})
    assert "项目「官网改版」（ID 12）群里没人回的问题" in text and "测试环境账号在哪？" in text and "小王" in text

    risk = proactive.input_text({"key": proactive.PROJECT_RISK, "title": "官网改版", "facts": {"tasks": [{"id": 7, "kind": "unowned"}]}})
    assert '"kind": "unowned"' in risk
    weekly = proactive.input_text({"key": proactive.PROJECT_WEEKLY, "title": "官网改版", "facts": {"counts": {"done": 2}}})
    assert '"done": []' in weekly and '"done": 2' in weekly
