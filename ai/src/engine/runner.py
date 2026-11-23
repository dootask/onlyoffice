"""执行一个 Run 段落（首次运行或某次 resume），把 LangGraph 流转成 AG-UI 事件。

一个 Run 可能被确认拆成多段：running → waiting_confirm → (resume) running → …
每段都由拿到段落锁的 worker 执行；状态、事件、检查点都在 Redis，任意 worker 可接续。
"""

import asyncio
import hashlib
import json
import logging
import time
from typing import Any, Dict, List, Optional

import httpx
from langchain_core.messages import AIMessage, AIMessageChunk, ToolMessage
from langgraph.types import Command

from helper import quota
from helper.config import APP_KEY

from . import events as ev
from . import proactive
from . import store as st
from .agent import CapabilityError, build_input, prepare
from .doo import describe, load_meta
from .events import EventLog, PartsBuilder, make_event, render_markdown

logger = logging.getLogger("ai")

FLUSH_INTERVAL = 0.08   # 文本增量合并间隔（秒）
CANCEL_POLL = 1.0
CALLBACK_TIMEOUT = 15


def segment_run_id(run: Dict[str, Any]) -> str:
    """当前段在 AG-UI 里的 runId：首段即 Run ID，确认恢复后的各段为 "{Run ID}.{序号}"。"""
    index = int(run.get("segment") or 0)
    return run["id"] if index == 0 else f"{run['id']}.{index}"


async def next_segment(rs: st.RunStore, run: Dict[str, Any], **fields) -> tuple:
    """进入新的一段（确认恢复 / 等待中取消），返回 (新 runId, 上一段 runId)。"""
    parent = segment_run_id(run)
    run["segment"] = int(run.get("segment") or 0) + 1
    await rs.update(run["id"], segment=run["segment"], **fields)
    return segment_run_id(run), parent


def agent_key() -> str:
    """主程序与插件之间的派生密钥（插件密钥鉴权）。"""
    return hashlib.sha256(f"{APP_KEY}:agent".encode()).hexdigest()


def _content_parts(msg: AIMessageChunk):
    """拆出 (推理增量, 正文增量)，兼容 reasoning_content 与 Anthropic/Gemini 风格内容块。"""
    reasoning = msg.additional_kwargs.get("reasoning_content") or ""
    text = ""
    content = msg.content
    if isinstance(content, str):
        text = content
    elif isinstance(content, list):
        for block in content:
            if isinstance(block, str):
                text += block
            elif isinstance(block, dict):
                btype = block.get("type")
                if btype == "text":
                    text += block.get("text") or ""
                elif btype == "thinking":
                    reasoning += block.get("thinking") or ""
                elif btype == "reasoning":
                    reasoning += block.get("reasoning") or block.get("text") or ""
    return reasoning, text


class Segment:
    """一次执行段的事件发射与状态跟踪。"""

    def __init__(self, client, run: Dict[str, Any]):
        self.run = run
        self.run_id = run["id"]
        self.log = EventLog(client, self.run_id)
        self.parts = PartsBuilder(run.get("parts") or [])
        self.usage = dict(run.get("usage") or {"input_tokens": 0, "output_tokens": 0})
        self.actions: List[Dict[str, Any]] = list(run.get("actions") or [])
        self.task: Optional[Dict[str, Any]] = run.get("task")  # submit_task 交回的结果（kind=task）
        self.interrupts: List[Dict[str, Any]] = []
        # 流式状态
        self._open: Optional[tuple] = None          # ("text"|"reasoning", message_id)
        self._buf = ""
        self._last_flush = 0.0
        self._tool_index: Dict[tuple, str] = {}     # (message_id, index) → tool_call_id
        self._tools_started: set = set()
        self._tools_ended: set = set()

    async def emit(self, event_type: str, **fields) -> None:
        event = make_event(event_type, **fields)
        self.parts.apply(event)
        await self.log.append(event)

    # ---- 文本/推理：合并增量，切换时收尾 ----

    async def _flush(self) -> None:
        if self._open and self._buf:
            kind, mid = self._open
            etype = ev.TEXT_MESSAGE_CONTENT if kind == "text" else ev.REASONING_MESSAGE_CONTENT
            await self.emit(etype, messageId=mid, delta=self._buf)
        self._buf = ""
        self._last_flush = time.monotonic()

    async def close_open(self) -> None:
        if not self._open:
            return
        await self._flush()
        kind, mid = self._open
        if kind == "text":
            await self.emit(ev.TEXT_MESSAGE_END, messageId=mid)
        else:
            await self.emit(ev.REASONING_MESSAGE_END, messageId=mid)
            await self.emit(ev.REASONING_END, messageId=mid)
        self._open = None

    async def _delta(self, kind: str, mid: str, delta: str) -> None:
        if self._open != (kind, mid):
            await self.close_open()
            if kind == "text":
                await self.emit(ev.TEXT_MESSAGE_START, messageId=mid, role="assistant")
            else:
                await self.emit(ev.REASONING_START, messageId=mid)
                await self.emit(ev.REASONING_MESSAGE_START, messageId=mid, role="reasoning")
            self._open = (kind, mid)
        self._buf += delta
        if time.monotonic() - self._last_flush >= FLUSH_INTERVAL:
            await self._flush()

    # ---- LangGraph 流 → 事件 ----

    async def on_message(self, msg, metadata: Dict[str, Any]) -> None:
        if not isinstance(msg, AIMessage):
            return  # 非流式模型整条下发 AIMessage，与 chunk 同样处理
        if "|" in (metadata.get("langgraph_checkpoint_ns") or ""):
            return  # 子 Agent 的内部输出不直接展示，结果经 task 工具返回
        mid = msg.id or "msg"
        reasoning, text = _content_parts(msg)
        if reasoning:
            await self._delta("reasoning", f"{mid}:r", reasoning)
        if text:
            await self._delta("text", mid, text)
        for chunk in getattr(msg, "tool_call_chunks", None) or []:
            key = (mid, chunk.get("index", 0))
            call_id = chunk.get("id")
            if call_id and key not in self._tool_index:
                await self.close_open()
                self._tool_index[key] = call_id
                self._tools_started.add(call_id)
                await self.emit(ev.TOOL_CALL_START, toolCallId=call_id, toolCallName=chunk.get("name") or "",
                                parentMessageId=mid)
            call_id = self._tool_index.get(key)
            if call_id and chunk.get("args"):
                await self.emit(ev.TOOL_CALL_ARGS, toolCallId=call_id, delta=chunk["args"])

    async def _end_tool_calls(self, message: AIMessage) -> None:
        meta = await load_meta()
        for call in message.tool_calls or []:
            call_id = call.get("id")
            if not call_id or call_id in self._tools_ended:
                continue
            if call_id not in self._tools_started:
                await self.close_open()
                self._tools_started.add(call_id)
                await self.emit(ev.TOOL_CALL_START, toolCallId=call_id, toolCallName=call.get("name") or "",
                                parentMessageId=message.id)
                await self.emit(ev.TOOL_CALL_ARGS, toolCallId=call_id,
                                delta=json.dumps(call.get("args") or {}, ensure_ascii=False))
            title, risk = _tool_title(call, meta)
            self._tools_ended.add(call_id)
            await self.emit(ev.TOOL_CALL_END, toolCallId=call_id, metadata={"title": title, "risk": risk})

    async def on_update(self, update: Dict[str, Any]) -> None:
        for node, value in (update or {}).items():
            if node == "__interrupt__":
                for item in value or ():
                    request = (getattr(item, "value", None) or {}).get("dootask_confirm")
                    if request:
                        self.interrupts.append({"interrupt_id": item.id, **request})
                continue
            if not isinstance(value, dict):
                continue
            for message in value.get("messages") or []:
                if isinstance(message, AIMessage):
                    await self.close_open()
                    await self._end_tool_calls(message)
                    usage = getattr(message, "usage_metadata", None) or {}
                    self.usage["input_tokens"] += int(usage.get("input_tokens") or 0)
                    self.usage["output_tokens"] += int(usage.get("output_tokens") or 0)
                elif isinstance(message, ToolMessage):
                    content = _tool_text(message.content)
                    await self.emit(ev.TOOL_CALL_RESULT, toolCallId=message.tool_call_id,
                                    messageId=message.id or f"{message.tool_call_id}:result", role="tool", content=content,
                                    metadata={"error": message.status == "error" or None})
            if "todos" in value and value["todos"] is not None:
                await self.close_open()
                await self.emit(ev.ACTIVITY_SNAPSHOT, messageId=f"plan:{self.run_id}", activityType=ev.ACTIVITY_PLAN,
                                content={"todos": value["todos"]})

    async def on_custom(self, chunk: Any) -> None:
        if not isinstance(chunk, dict):
            return
        if chunk.get("dootask_action"):
            self.actions.append({**chunk["dootask_action"], "at": int(time.time())})
        if chunk.get("dootask_task"):
            self.task = chunk["dootask_task"]
        if chunk.get("dootask_card"):
            await self.close_open()
            card = chunk["dootask_card"]
            await self.emit(ev.ACTIVITY_SNAPSHOT, messageId=card["id"], activityType=ev.ACTIVITY_CARD,
                            content={k: v for k, v in card.items() if k != "id"})


def _tool_text(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list) and all(isinstance(b, dict) and b.get("type") == "text" for b in content):
        return "".join(b.get("text") or "" for b in content)
    return json.dumps(content, ensure_ascii=False)


def _tool_title(call: Dict[str, Any], meta) -> tuple:
    name = call.get("name") or ""
    args = call.get("args") or {}
    if name == "doo" and isinstance(args.get("args"), list):
        _, title, risk = describe(args["args"], meta)
        return title, risk
    titles = {
        "search_help_docs": "检索帮助文档", "show_card": "展示结果卡片", "write_todos": "更新计划", "task": "子任务",
        "read_file": "读取暂存结果", "write_file": "暂存结果", "edit_file": "编辑暂存结果",
        "ls": "查看暂存区", "glob": "查找暂存结果", "grep": "搜索暂存结果",
    }
    return titles.get(name, name), "read" if name in titles else None


# ---------------------------------------------------------------------------
# 执行段
# ---------------------------------------------------------------------------

async def execute(app, run_id: str, resume: Optional[Dict[str, Any]] = None) -> None:
    """执行一个段落。resume 为 {interrupt_id: decision} 时从检查点继续。"""
    client = app.state.redis_manager.client
    rs = st.RunStore(client)
    if not await rs.acquire(run_id):
        logger.info("run %s 段落已在其他 worker 执行", run_id)
        return
    run = None
    try:
        run = await rs.get(run_id)
        if run is None or run["status"] in st.TERMINAL:
            return
        payload = run["payload"]
        userid = (payload.get("user") or {}).get("userid", 0)
        await rs.user_acquire(userid, run_id)
        if resume is None and run["status"] == st.QUEUED:
            await rs.update(run_id, status=st.RUNNING)
            seg = Segment(client, run)
            await seg.emit(ev.RUN_STARTED, threadId=payload["thread_id"], runId=run_id)
        else:
            # 确认后恢复：AG-UI 里是同一 thread 上的新一段，input.resume 带上各确认项的结果
            seg_id, parent = await next_segment(rs, run, status=st.RUNNING)
            seg = Segment(client, run)
            items = [ev.resume_of(p["id"], (resume or {}).get(p["interrupt_id"]) or {}) for p in run.get("pending_confirms") or []]
            await seg.emit(ev.RUN_STARTED, threadId=payload["thread_id"], runId=seg_id, parentRunId=parent,
                           input={"threadId": payload["thread_id"], "runId": seg_id, "resume": items})

        status, error = await _stream(app, rs, seg, payload, resume)
        await _finish(app, rs, seg, status, error)
    except Exception as e:  # noqa: BLE001 —— 任何异常都要收尾成终态
        logger.exception("run %s 执行异常", run_id)
        if run is not None and run.get("status") not in st.TERMINAL:
            seg = Segment(client, await rs.get(run_id) or run)
            await _finish(app, rs, seg, st.ERROR, str(e) or e.__class__.__name__)
    finally:
        if run is not None:
            await rs.user_release((run["payload"].get("user") or {}).get("userid", 0), run_id)
        await rs.release(run_id)


async def _stream(app, rs: st.RunStore, seg: Segment, payload: Dict[str, Any], resume) -> tuple:
    """跑图并转事件，返回 (状态, 错误信息)。"""
    rag_enabled = bool(getattr(app.state, "kb_loaded", False)) and bool(payload.get("rag_enabled", 1))
    checkpointer = getattr(app.state, "checkpointer", None)

    sink: Dict[str, Any] = {}

    # 组装和读检查点也在任务里：卡住时照样能停止、受超时约束，不一直占着并发名额
    async def consume():
        quota.collect(sink)
        graph, config = await prepare(payload, checkpointer=checkpointer, rag_enabled=rag_enabled)
        graph_input = Command(resume=resume) if resume is not None else await build_input(payload, graph, config, checkpointer=checkpointer)
        async for mode, chunk in graph.astream(graph_input, config, stream_mode=["messages", "updates", "custom"]):
            if mode == "messages":
                await seg.on_message(*chunk)
            elif mode == "updates":
                await seg.on_update(chunk)
            elif mode == "custom":
                await seg.on_custom(chunk)
        await seg.close_open()

    budget = max(st.RUN_ACTIVE_LIMIT - int(seg.run.get("active_ms") or 0) / 1000, 5)
    started = time.monotonic()
    task = asyncio.create_task(consume())
    cancelled = False
    try:
        while not task.done():
            done, _ = await asyncio.wait({task}, timeout=CANCEL_POLL)
            if done:
                break
            if await rs.cancel_requested(seg.run_id):
                cancelled = True
                task.cancel()
            elif time.monotonic() - started > budget:
                task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
    finally:
        seg.run["active_ms"] = int(seg.run.get("active_ms") or 0) + int((time.monotonic() - started) * 1000)
        if sink.get("quota"):
            seg.run["quota"] = sink["quota"]
        await seg.close_open()

    if task.cancelled():
        return (st.CANCELLED, None) if cancelled else (st.ERROR, "运行超时（超过 10 分钟）")
    exc = task.exception()
    if isinstance(exc, CapabilityError):
        return st.ERROR, str(exc)
    if exc is not None:
        logger.error("run %s 模型/工具异常：%s", seg.run_id, exc, exc_info=exc)
        if (sink.get("quota") or {}).get("exhausted"):
            return st.ERROR, quota.QUOTA_EXHAUSTED_MSG
        return st.ERROR, _friendly_error(exc)
    if seg.interrupts:
        return st.WAITING_CONFIRM, None
    return st.DONE, None


def _friendly_error(exc: BaseException) -> str:
    text = str(exc) or exc.__class__.__name__
    lowered = text.lower()
    if "image" in lowered and ("support" in lowered or "invalid" in lowered):
        return "当前模型不支持图片，请换用其他模型"
    if "context" in lowered and ("length" in lowered or "exceed" in lowered):
        return "对话内容超出模型上下文长度，请新建会话"
    if "401" in text or "api key" in lowered or "unauthorized" in lowered:
        return "模型鉴权失败，请检查 AI 设置中的密钥"
    return text[:500]


async def _finish(app, rs: st.RunStore, seg: Segment, status: str, error: Optional[str]) -> None:
    run_id = seg.run_id
    fields: Dict[str, Any] = {"status": status, "usage": seg.usage, "actions": seg.actions,
                              "active_ms": seg.run.get("active_ms", 0), "quota": seg.run.get("quota"), "task": seg.task}
    if status == st.WAITING_CONFIRM:
        expires_at = int(time.time()) + st.CONFIRM_TIMEOUT
        pending = []
        for item in seg.interrupts:
            pending.append({**item, "expires_at": expires_at})
        fields.update(pending_confirms=pending, decisions={})
        await rs.mark_waiting(run_id, expires_at)
        await seg.emit(ev.RUN_FINISHED, threadId=seg.run["payload"]["thread_id"], runId=segment_run_id(seg.run),
                       outcome={"type": "interrupt", "interrupts": [ev.interrupt_of(p) for p in pending]})
    elif status == st.ERROR:
        await seg.emit(ev.RUN_ERROR, message=error or "运行失败", code="run_error")
    elif status == st.CANCELLED:
        await seg.emit(ev.RUN_ERROR, message="已停止", code=ev.ERROR_CANCELLED)
    else:
        await seg.emit(ev.RUN_FINISHED, threadId=seg.run["payload"]["thread_id"], runId=segment_run_id(seg.run),
                       outcome={"type": "success"})
    if error:
        fields["error"] = error
    fields["parts"] = seg.parts.parts
    run = await rs.update(run_id, **fields)
    if run is not None:
        await notify(app, run)


# ---------------------------------------------------------------------------
# 回调：主程序落库（会话与聊天消息都由主程序写）
# ---------------------------------------------------------------------------

def result_of(run: Dict[str, Any]) -> Dict[str, Any]:
    parts = run.get("parts") or []
    text = render_markdown(parts, final=True)
    return {
        "run_id": run["id"],
        "thread_id": run["payload"].get("thread_id"),
        "status": run["status"],
        "parts": parts,
        "text": text,
        # 主动运行判断没什么可说
        "empty": run["payload"].get("kind") == "proactive" and run["status"] == st.DONE and proactive.is_nothing(text),
        "usage": run.get("usage") or {},
        "model": (run["payload"].get("model") or {}).get("name"),
        "actions": run.get("actions") or [],
        "task": run.get("task"),
        "error": run.get("error"),
        "quota": run.get("quota"),
        "pending_confirms": [{k: v for k, v in p.items() if k != "interrupt_id"} for p in run.get("pending_confirms") or []]
        if run["status"] == st.WAITING_CONFIRM else [],
    }


async def notify(app, run: Dict[str, Any]) -> None:
    payload = run["payload"]
    result = result_of(run)
    callback = payload.get("callback") or {}
    if callback.get("url"):
        try:
            async with httpx.AsyncClient(timeout=CALLBACK_TIMEOUT) as client:
                await client.post(callback["url"], json={**result, "meta": callback.get("meta")},
                                  headers={"Authorization": f"Bearer {agent_key()}"})
        except Exception as e:  # noqa: BLE001 —— 主程序有对账兜底
            logger.warning("run %s 回调失败：%s", run["id"], e)
