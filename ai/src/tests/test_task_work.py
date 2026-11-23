# tests/test_task_work.py
"""交给员工的任务：输入组装、只读加建子任务、submit_task 交回结果。不需要 Redis。"""

import asyncio

import pytest

from engine import doo
from engine.agent import _tools
from engine.api import normalize_payload
from engine.doo import READ_ONLY_NOTE, DooTool, describe_tool
from engine.prompts import build_system_prompt
from engine.runner import Segment, result_of
from engine.task_work import SubmitTaskTool, allows_write, build_submit, input_text

BASE = {"thread_id": "task:7:1", "model": {"type": "openai", "name": "gpt"}, "user": {"userid": 1, "token": "t"}}


def task_payload(mode="start", text=""):
    return {**BASE, "kind": "task", "input": {"text": "", "images": []},
            "employee": {"name": "资料整理员", "preset": "researcher", "skills": ["task", "project", "file"]},
            "task": {"task_id": 7, "name": "竞品调研", "project_id": 3, "project": "官网", "round": 1,
                     "mode": mode, "text": text, "now": "2026-11-23 10:00 Monday"}}


def test_input_by_mode():
    body = normalize_payload(task_payload())
    assert '"name": "竞品调研"' in body["input"]["text"] and "2026-11-23 10:00" in body["input"]["text"]
    assert "补充竞品价格" in input_text(task_payload("revise", "补充竞品价格")["task"])
    assert "张三：用 A 方案" in input_text(task_payload("resume", "张三：用 A 方案")["task"])
    with pytest.raises(ValueError):
        normalize_payload({**BASE, "kind": "task"})


def test_scene_prompt_names_the_task():
    prompt = build_system_prompt(task_payload(), rag_enabled=False)
    assert "任务场景" in prompt and "doo task subtask 7" in prompt and "submit_task" in prompt


def test_allows_only_subtask_of_this_task():
    assert allows_write(["task", "subtask", "7", "整理资料"], 7)
    assert not allows_write(["task", "subtask", "8", "整理资料"], 7)
    assert not allows_write(["task", "subtask", "--name", "7"], 7)
    assert not allows_write(["task", "update", "7", "--name", "x"], 7)
    assert not allows_write(["task", "subtask", "7", "x"], 0)


def test_task_doo_is_read_only_plus_subtask(monkeypatch):
    meta = {"task list": {"risk": "read", "title": "任务列表"}, "task subtask": {"risk": "write", "title": "创建子任务"},
            "task done": {"risk": "write", "title": "完成任务"}}

    async def load_meta():
        return meta

    calls = []

    async def call(self, argv):
        calls.append(argv)
        return 0, {"ok": True, "data": {}}, "{}"

    monkeypatch.setattr(doo, "load_meta", load_meta)
    monkeypatch.setattr(DooTool, "_call", call)
    tool = DooTool(read_only=True, subtask_of=7)
    text, _ = asyncio.run(tool._arun(["task", "done", "7"]))
    assert READ_ONLY_NOTE in text[0]["text"]
    asyncio.run(tool._arun(["task", "subtask", "8", "x"]))
    assert not calls
    asyncio.run(tool._arun(["task", "subtask", "7", "整理资料"]))
    assert calls == [["task", "subtask", "7", "整理资料", "--json"]]
    assert "task subtask 7" in describe_tool(None, read_only=True, subtask_of=7)


def test_task_tools():
    tools = asyncio.run(_tools(task_payload(), False))
    assert [type(t) for t in tools] == [DooTool, SubmitTaskTool]
    assert tools[0].read_only and tools[0].subtask_of == 7


def test_build_submit():
    done = build_submit({"status": "done", "message": "做完了", "title": "竞" * 80, "document": "# 结论"})
    assert done == {"status": "done", "message": "做完了", "title": "竞" * 60, "document": "# 结论"}
    ask = build_submit({"status": "need_help", "message": "预算多少？", "document": "草稿"})
    assert ask["document"] == ""
    for bad in ({"status": "done", "message": "x", "document": ""},
                {"status": "need_help", "message": ""},
                {"status": "ok", "message": "x"}):
        with pytest.raises(ValueError):
            build_submit(bad)


def test_submit_reaches_the_result():
    run = {"id": "r", "status": "done", "payload": {"kind": "task", "thread_id": "task:7:1"}, "parts": []}
    seg = Segment(None, run)
    value = {"status": "done", "message": "m", "title": "t", "document": "d"}
    asyncio.run(seg.on_custom({"dootask_task": value}))
    assert seg.task == value
    assert result_of({**run, "task": seg.task})["task"] == value
    assert result_of(run)["task"] is None
    assert "参数错误" in asyncio.run(SubmitTaskTool()._arun(status="done", message="x", document=""))
