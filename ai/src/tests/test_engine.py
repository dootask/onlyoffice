# tests/test_engine.py
"""引擎端到端（假模型 + 假 doo + 真 Redis/检查点）：确认流程、拒绝、取消、旧接口渲染。

需要可用的 Redis（含 RedisJSON / RediSearch），在插件容器内运行：
    PYTHONPATH=/app pytest tests/test_engine.py
"""

import asyncio
import json
import os
import stat
import textwrap
import uuid
from types import SimpleNamespace
from typing import Any, List

import pytest
import pytest_asyncio
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_core.outputs import ChatGeneration, ChatResult




class ScriptedModel(BaseChatModel):
    """按脚本依次返回消息的假模型。"""

    script: List[Any]
    calls: List[Any] = []

    @property
    def _llm_type(self) -> str:
        return "scripted"

    def bind_tools(self, tools, **kwargs):
        return self

    def _generate(self, messages, stop=None, run_manager=None, **kwargs):
        self.calls.append(messages)
        item = self.script.pop(0) if self.script else AIMessage(content="（脚本已用完）")
        return ChatResult(generations=[ChatGeneration(message=item)])


FAKE_DOO = textwrap.dedent("""\
    #!/bin/sh
    echo "$@" >> "$DOO_LOG"
    case "$*" in
      "meta --json")
        echo '{"ok":true,"data":{"commands":[{"command":"task delete","short":"删除任务","risk":"danger"},{"command":"task list","short":"任务列表","risk":"read"}]}}' ;;
      *"task delete"*"--yes"*)
        echo '{"ok":true,"data":{"deleted":[5]}}' ;;
      *"task delete"*)
        echo '{"ok":false,"code":"needs_confirm","message":"需要确认","confirm":{"summary":"删除任务 #5","command":"task delete","risk":"danger","targets":[{"type":"task","id":5}]}}'
        exit 4 ;;
      *)
        echo '{"ok":true,"data":[]}' ;;
    esac
""")


@pytest_asyncio.fixture
async def env(tmp_path, monkeypatch):
    from engine import agent as agent_mod
    from engine import doo as doo_mod
    from helper.lifespan import _init_checkpointer
    from helper.redis import RedisManager

    doo_bin = tmp_path / "doo"
    doo_bin.write_text(FAKE_DOO)
    doo_bin.chmod(doo_bin.stat().st_mode | stat.S_IEXEC)
    log = tmp_path / "doo.log"
    monkeypatch.setattr(doo_mod, "DOO_BIN", str(doo_bin))
    monkeypatch.setattr(doo_mod, "_meta", None)
    real_env = doo_mod.DooTool._env
    monkeypatch.setattr(doo_mod.DooTool, "_env", lambda self: {**real_env(self), "DOO_LOG": str(log)})

    holder = {}
    monkeypatch.setattr(agent_mod, "_model", lambda cfg: holder["model"])

    async def no_mcp(*a, **k):
        return []
    monkeypatch.setattr("helper.mcp.load_mcp_tools_for_model", no_mcp)

    RedisManager._instance = None
    redis_manager = RedisManager()
    state = SimpleNamespace(redis_manager=redis_manager, checkpointer=await _init_checkpointer(), kb_loaded=False)
    app = SimpleNamespace(state=state)
    yield SimpleNamespace(app=app, holder=holder, log=log)
    await redis_manager.client.aclose()
    RedisManager._instance = None


def payload(**extra):
    base = {
        "thread_id": f"test:{uuid.uuid4().hex}",
        "kind": "chat",
        "tier": "deep",
        "model": {"type": "openai", "name": "scripted-test"},
        "user": {"userid": 990001, "token": "test-token", "nickname": "测试"},
        "input": {"text": "删掉任务 5"},
    }
    base.update(extra)
    return base


async def wait_status(app, run_id, statuses, timeout=20.0):
    from engine.store import RunStore
    rs = RunStore(app.state.redis_manager.client)
    deadline = asyncio.get_event_loop().time() + timeout
    while asyncio.get_event_loop().time() < deadline:
        run = await rs.get(run_id)
        if run and run["status"] in statuses:
            await asyncio.sleep(0.2)  # 让锁释放
            return run
        await asyncio.sleep(0.1)
    raise AssertionError(f"run {run_id} 未在 {timeout}s 内进入 {statuses}，当前 {run and run['status']}")


def delete_call(call_id="call_del"):
    return AIMessage(content="", tool_calls=[{"id": call_id, "name": "doo", "args": {"args": ["task", "delete", "5", "--yes"]}}])


@pytest.mark.asyncio
async def test_confirm_approve_flow(env):
    from engine.api import create_run, decide
    from engine.events import EventLog

    env.holder["model"] = ScriptedModel(script=[delete_call(), AIMessage(content="已删除任务 5。")])
    run = await create_run(env.app, payload())
    waiting = await wait_status(env.app, run["id"], {"waiting_confirm", "error", "done"})
    assert waiting["status"] == "waiting_confirm", waiting.get("error")
    # 模型自带的 --yes 被剥掉，doo 只执行了不带 --yes 的预检
    calls = env.log.read_text().splitlines()
    assert any(c.startswith("task delete 5 --json") for c in calls)
    assert not any("--yes" in c for c in calls)
    confirm = [p for p in waiting["parts"] if p["type"] == "confirm"]
    assert confirm and confirm[0]["summary"] == "删除任务 #5" and confirm[0]["status"] == "pending"

    result = await decide(env.app, run["id"], {"call_del": "approved"}, by=990001)
    assert result == {"resumed": True}
    done = await wait_status(env.app, run["id"], {"done", "error"})
    assert done["status"] == "done", done.get("error")
    assert any("task delete 5 --yes --json" in c for c in env.log.read_text().splitlines())

    types = [p["type"] for p in done["parts"]]
    assert types.count("tool") == 1
    tool = next(p for p in done["parts"] if p["type"] == "tool")
    assert tool["status"] == "done" and tool["title"] == "删除任务" and tool["risk"] == "danger"
    assert next(p for p in done["parts"] if p["type"] == "confirm")["status"] == "approved"
    assert done["parts"][-1] == {"type": "text", "id": done["parts"][-1]["id"], "text": "已删除任务 5。"}
    assert any(a.get("command") == "task delete" and a.get("ok") for a in done["actions"])

    events = await EventLog(env.app.state.redis_manager.client, run["id"]).all()
    kinds = [e["type"] for e in events]
    assert kinds[0] == "RUN_STARTED" and kinds[-1] == "RUN_FINISHED"
    assert kinds.count("RUN_FINISHED") == 2  # interrupt + success
    # AG-UI：中断用 outcome.interrupts，恢复是同一 thread 上带 resume 的新一段
    finished = [e for e in events if e["type"] == "RUN_FINISHED"]
    interrupt = finished[0]["outcome"]
    assert interrupt["type"] == "interrupt" and interrupt["interrupts"][0]["id"] == "call_del"
    assert interrupt["interrupts"][0]["toolCallId"] == "call_del" and interrupt["interrupts"][0]["expiresAt"].endswith("Z")
    assert finished[1]["outcome"] == {"type": "success"} and finished[1]["runId"] == f"{run['id']}.1"
    started = [e for e in events if e["type"] == "RUN_STARTED"]
    assert started[1]["parentRunId"] == run["id"]
    assert started[1]["input"]["resume"][0]["interruptId"] == "call_del"
    assert started[1]["input"]["resume"][0]["payload"] == {"approved": True}
    assert not any(e["type"] == "CUSTOM" for e in events)


@pytest.mark.asyncio
async def test_confirm_reject_flow(env):
    from engine.api import create_run, decide

    model = ScriptedModel(script=[delete_call(), AIMessage(content="好的，已取消。")])
    env.holder["model"] = model
    run = await create_run(env.app, payload())
    await wait_status(env.app, run["id"], {"waiting_confirm"})
    await decide(env.app, run["id"], {"call_del": "rejected"})
    done = await wait_status(env.app, run["id"], {"done", "error"})
    assert done["status"] == "done"
    assert not any("--yes" in c for c in env.log.read_text().splitlines())
    # 拒绝作为工具结果交还模型
    last_input = model.calls[-1]
    assert "用户拒绝了该操作" in str(last_input[-1].content)
    assert next(p for p in done["parts"] if p["type"] == "confirm")["status"] == "rejected"


@pytest.mark.asyncio
async def test_follow_up_uses_checkpoint(env):
    from engine.api import create_run

    p = payload(input={"text": "你好"})
    model = ScriptedModel(script=[AIMessage(content="你好！"), AIMessage(content="第二轮")])
    env.holder["model"] = model
    run = await create_run(env.app, p)
    await wait_status(env.app, run["id"], {"done"})
    p2 = {**p, "input": {"text": "还记得吗"}, "history": [{"role": "user", "content": "不应被使用"}]}
    run2 = await create_run(env.app, p2)
    await wait_status(env.app, run2["id"], {"done"})
    texts = [str(m.content) for m in model.calls[-1]]
    assert any("你好！" == t for t in texts)
    assert not any("不应被使用" in t for t in texts)


@pytest.mark.asyncio
async def test_cancel_while_waiting(env):
    from engine.api import cancel_run, create_run
    from engine.events import EventLog

    env.holder["model"] = ScriptedModel(script=[delete_call()])
    run = await create_run(env.app, payload())
    await wait_status(env.app, run["id"], {"waiting_confirm"})
    assert await cancel_run(env.app, run["id"]) is True
    done = await wait_status(env.app, run["id"], {"cancelled"})
    assert next(p for p in done["parts"] if p["type"] == "confirm")["status"] == "rejected"
    events = await EventLog(env.app.state.redis_manager.client, run["id"]).all()
    assert events[-1]["type"] == "RUN_ERROR" and events[-1]["code"] == "cancelled"
    assert events[-2]["input"]["resume"] == [{"interruptId": "call_del", "status": "cancelled"}]


@pytest.mark.asyncio
async def test_capability_error(env, monkeypatch):
    from engine import agent as agent_mod
    from engine.api import create_run

    monkeypatch.setattr(agent_mod, "model_capability", lambda t, n: {"tools": True, "vision": False})
    env.holder["model"] = ScriptedModel(script=[])
    run = await create_run(env.app, payload(input={"text": "看图", "images": ["data:image/png;base64,AAAA"]}))
    done = await wait_status(env.app, run["id"], {"error", "done"})
    assert done["status"] == "error" and "不支持图片" in done["error"]


@pytest.mark.asyncio
async def test_legacy_sse_renders_markdown(env):
    from engine.api import create_run
    from engine.legacy import legacy_sse

    env.holder["model"] = ScriptedModel(script=[AIMessage(content="**完成**")])
    run = await create_run(env.app, payload(input={"text": "hi"}))
    await wait_status(env.app, run["id"], {"done"})
    out = [chunk async for chunk in legacy_sse(env.app.state.redis_manager.client, run["id"], "1")]
    assert out[0].startswith("id: 1\nevent: replace")
    assert json.loads(out[0].split("data: ", 1)[1])["content"] == "**完成**"
    assert "event: done" in out[-1]


@pytest.mark.asyncio
async def test_card_in_run_parts(env):
    from engine.api import create_run

    card_call = AIMessage(content="", tool_calls=[{"id": "call_card", "name": "show_card",
                                                   "args": {"card": "batch_preview", "project_id": 3, "items": [{"name": "写周报"}]}}])
    env.holder["model"] = ScriptedModel(script=[card_call, AIMessage(content="找到 1 个任务。")])
    run = await create_run(env.app, payload(input={"text": "我的任务"}))
    done = await wait_status(env.app, run["id"], {"done", "error"})
    assert done["status"] == "done", done.get("error")
    card = next(p for p in done["parts"] if p["type"] == "card")
    assert card["id"] == "call_card" and card["data"]["items"][0]["name"] == "写周报"
    tool = next(p for p in done["parts"] if p["type"] == "tool")
    assert tool["title"] == "展示结果卡片"


@pytest.mark.asyncio
@pytest.mark.parametrize("decision", ["approved", "rejected"])
async def test_employee_send_always_confirms(env, decision):
    from engine.api import create_run, decide

    def sent():
        lines = env.log.read_text().splitlines() if env.log.exists() else []
        return [line for line in lines if line.startswith("message send")]

    send = AIMessage(content="", tool_calls=[{"id": "call_send", "name": "doo",
                                              "args": {"args": ["message", "send", "--dialog", "7", "--text", "开会", "-y"]}}])
    env.holder["model"] = ScriptedModel(script=[send, AIMessage(content="好了")])
    run = await create_run(env.app, payload(employee={"name": "小项", "skills": ["message"]}, input={"text": "通知开会"}))
    waiting = await wait_status(env.app, run["id"], {"waiting_confirm", "error", "done"})
    assert waiting["status"] == "waiting_confirm", waiting.get("error")
    assert sent() == []
    confirm = next(p for p in waiting["parts"] if p["type"] == "confirm")
    assert "会话 #7" in confirm["summary"] and "开会" in confirm["summary"]

    await decide(env.app, run["id"], {"call_send": decision}, by=990001)
    done = await wait_status(env.app, run["id"], {"done", "error"})
    assert done["status"] == "done", done.get("error")
    assert sent() == (["message send --dialog 7 --text 开会 --yes --json"] if decision == "approved" else [])


@pytest.mark.asyncio
async def test_employee_without_skill_never_runs_command(env):
    from engine.api import create_run

    env.holder["model"] = ScriptedModel(script=[delete_call(), AIMessage(content="我不会做这个")])
    run = await create_run(env.app, payload(employee={"name": "小项", "skills": ["message"]}))
    done = await wait_status(env.app, run["id"], {"waiting_confirm", "done", "error"})
    assert done["status"] == "done", done.get("error")
    assert "task delete" not in (env.log.read_text() if env.log.exists() else "")


@pytest.mark.asyncio
async def test_usage_recorded_once(env):
    from engine import usage
    from engine.api import create_run
    from engine.runner import notify
    from engine.store import RunStore

    client = env.app.state.redis_manager.client
    employee, member = uuid.uuid4().int % 10**9, uuid.uuid4().int % 10**9
    env.holder["model"] = ScriptedModel(script=[AIMessage(content="好")])
    run = await create_run(env.app, payload(
        employee={"userid": employee, "skills": []},
        user={"userid": member, "token": "t"},
        input={"text": "你好"},
    ))
    await wait_status(env.app, run["id"], {"done"})
    await notify(env.app, await RunStore(client).get(run["id"]))  # 重复通知不重复记
    data = await usage.summary(client)
    assert [r["runs"] for r in data["employees"] if r["userid"] == employee] == [1]
    assert [r["runs"] for r in data["users"] if r["userid"] == member] == [1]


@pytest.mark.asyncio
async def test_bot_input_strips_image_tags():
    from engine.api import normalize_payload

    body = normalize_payload(payload(kind="bot", input={"text": '看 <img src="x.png">'}))
    assert "<img" not in body["input"]["text"]


def test_render_markdown_fallback():
    from engine.events import render_markdown

    parts = [
        {"type": "reasoning", "text": "想想"},
        {"type": "tool", "title": "删除任务", "name": "doo"},
        {"type": "tool", "title": "展示结果卡片", "name": "show_card"},
        {"type": "step", "items": [{"content": "查询", "status": "completed"}]},
        {"type": "confirm", "status": "approved", "summary": "删除任务 #5"},
        {"type": "text", "text": "好了"},
    ]
    md = render_markdown(parts)
    assert "::: reasoning\n想想\n:::" in md
    assert "<tool-use>Tool: 删除任务</tool-use>" in md
    assert "展示结果卡片" not in md
    assert "已确认：删除任务 #5" in md
    assert md.endswith("好了")
    # 最终正文不含推理、工具行与计划
    assert render_markdown(parts, final=True) == "> 已确认：删除任务 #5\n\n好了"


@pytest.mark.asyncio
async def test_show_card_emits_card_part():
    from engine.cards import ShowCardTool, build_card
    from engine.events import PartsBuilder, render_markdown

    value = build_card({"card": "batch_preview", "title": "拆解", "project_id": 3, "items": [{"name": "写周报"}]}, "c1")
    builder = PartsBuilder()
    content = {k: v for k, v in value.items() if k != "id"}
    builder.apply({"type": "ACTIVITY_SNAPSHOT", "messageId": value["id"], "activityType": "dootask.card", "content": content})
    assert builder.parts[0]["type"] == "card" and builder.parts[0]["card"] == "batch_preview" and builder.parts[0]["id"] == "c1"
    assert "- 写周报" in render_markdown(builder.parts)
    # 任务列表不再走卡片
    with pytest.raises(ValueError):
        build_card({"card": "task_list", "tasks": [{"id": 5, "name": "写周报"}]}, "c0")

    preview = build_card({"card": "batch_preview", "project_id": 3, "project_name": "官网",
                          "items": [{"name": "设计", "end_at": "2026-11-01 18:00", "owner": [1, 0]}, {"name": " "}]}, "c2")
    assert preview["data"]["items"] == [{"name": "设计", "owner": [1], "end_at": "2026-11-01 18:00"}]
    assert "项目「官网」" in preview["fallback"]

    with pytest.raises(ValueError):
        build_card({"card": "batch_preview", "items": [{"name": "a"}]}, "c3")
    # 参数错误时返回给模型而不是抛出
    out = await ShowCardTool().ainvoke({"name": "show_card", "args": {"card": "batch_preview", "project_id": 3, "items": []}, "id": "c9", "type": "tool_call"})
    assert "卡片参数错误" in out.content
    out = await ShowCardTool().ainvoke({"name": "show_card", "args": {"card": "batch_preview", "project_id": 3, "items": [{"name": "a"}]}, "id": "c10", "type": "tool_call"})
    assert out.content.startswith("卡片已展示给用户。")


def test_describe_longest_prefix():
    from engine.doo import describe

    meta = {"task": {"title": "任务", "risk": "read"}, "task delete": {"title": "删除任务", "risk": "danger"}}
    assert describe(["task", "delete", "5", "--json"], meta) == ("task delete", "删除任务", "danger")
    assert describe(["task", "--help"], meta) == ("task", "任务", "read")
    assert describe(["nope", "x"], meta) == ("nope x", "nope x", "write")


if os.environ.get("REDIS_HOST") is None:  # 本地无 Redis 时跳过需要 Redis 的用例
    pytestmark = [pytest.mark.skip(reason="需要 Redis")]


@pytest.mark.asyncio
async def test_reset_keeps_waiting_run_and_starts_clean(env):
    from engine import threads
    from engine.api import create_run, decide

    env.holder["model"] = ScriptedModel(script=[delete_call(), AIMessage(content="已删除任务 5。")])
    body = payload()
    thread = body["thread_id"]
    run = await create_run(env.app, body)
    waiting = await wait_status(env.app, run["id"], {"waiting_confirm", "error", "done"})
    assert waiting["status"] == "waiting_confirm", waiting.get("error")

    fresh = ScriptedModel(script=[AIMessage(content="你好")])
    env.holder["model"] = fresh
    second = await create_run(env.app, payload(thread_id=thread, reset=True, input={"text": "新话题"}))
    assert (await wait_status(env.app, second["id"], {"done", "error"}))["status"] == "done"
    assert "删掉任务 5" not in str(fresh.calls[-1])

    env.holder["model"] = ScriptedModel(script=[AIMessage(content="已删除任务 5。")])
    await decide(env.app, run["id"], {"call_del": "approved"}, by=990001)
    assert (await wait_status(env.app, run["id"], {"done", "error"}))["status"] == "done"
    assert await threads.current(env.app.state.redis_manager.client, thread) == f"{thread}#1"


@pytest.mark.asyncio
async def test_retired_thread_is_deleted_by_sweep(env, monkeypatch):
    from engine import threads
    from engine.api import create_run

    env.holder["model"] = ScriptedModel(script=[AIMessage(content="好")])
    body = payload(input={"text": "记住"})
    thread = body["thread_id"]
    run = await create_run(env.app, body)
    await wait_status(env.app, run["id"], {"done", "error"})
    saver = env.app.state.checkpointer
    config = {"configurable": {"thread_id": thread, "checkpoint_ns": ""}}
    assert await saver.aget_tuple(config) is not None
    monkeypatch.setattr(threads, "RETIRE_AFTER", -1)
    client = env.app.state.redis_manager.client
    await threads.reset(client, thread)
    await threads.sweep(client, saver)
    assert await saver.aget_tuple(config) is None


@pytest.mark.asyncio
async def test_cancel_while_preparing(env, monkeypatch):
    from engine import runner
    from engine.api import cancel_run, create_run

    async def hang(*args, **kwargs):
        await asyncio.sleep(3600)

    monkeypatch.setattr(runner, "prepare", hang)
    run = await create_run(env.app, payload())
    await wait_status(env.app, run["id"], {"running"})
    await cancel_run(env.app, run["id"])
    assert (await wait_status(env.app, run["id"], {"cancelled", "error"}))["status"] == "cancelled"
