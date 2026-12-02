"""/runs 接口（主程序以插件密钥调用；事件流以 stream_token 鉴权供前端直连）。"""

import asyncio
import hmac
import json
import logging
from typing import Any, Dict, Optional

from fastapi import APIRouter, Header, Request
from fastapi.responses import JSONResponse, StreamingResponse

from helper.utils import process_html_content

from . import events as ev
from . import proactive, task_work
from . import store as st
from . import threads
from .doo import MODES
from .runner import agent_key, execute, notify, result_of

logger = logging.getLogger("ai")

router = APIRouter()

SSE_BLOCK_MS = 15000
SWEEP_INTERVAL = 30


def _authorized(authorization: str) -> bool:
    token = (authorization or "").removeprefix("Bearer ").strip()
    return bool(token) and hmac.compare_digest(token, agent_key())


def _err(code: str, msg: str, status: int = 400) -> JSONResponse:
    return JSONResponse({"ok": False, "code": code, "message": msg}, status_code=status)


def spawn(app, run_id: str, resume: Optional[Dict[str, Any]] = None) -> None:
    """后台执行段落；持有引用避免任务被回收。"""
    tasks = app.state.__dict__.setdefault("run_tasks", set())
    task = asyncio.create_task(execute(app, run_id, resume))
    tasks.add(task)
    task.add_done_callback(tasks.discard)


def _store(request: Request) -> st.RunStore:
    return st.RunStore(request.app.state.redis_manager.client)


def normalize_payload(body: Dict[str, Any]) -> Dict[str, Any]:
    """校验并补默认值；不合法抛 ValueError。"""
    model = body.get("model") or {}
    user = body.get("user") or {}
    if not body.get("thread_id"):
        raise ValueError("缺少 thread_id")
    if not model.get("type") or not model.get("name"):
        raise ValueError("缺少模型配置")
    if not user.get("userid") or not user.get("token"):
        raise ValueError("缺少用户身份")
    kind = body.get("kind") or "chat"
    if kind not in ("chat", "compose", "bot", "proactive", "task"):
        raise ValueError("kind 不合法")
    body["kind"] = kind
    # 权限模式只对成员在私聊 / 浮窗 / 群里发起的运行有意义，其余按 auto
    mode = body.get("mode") if kind == "bot" else None
    body["mode"] = mode if mode in MODES else "auto"
    inp = body.get("input") or {}
    if kind == "proactive":
        if not isinstance(body.get("proactive"), dict):
            raise ValueError("缺少主动消息参数")
        inp = body["input"] = {"text": proactive.input_text(body["proactive"]), "images": []}
    if kind == "task":
        if not isinstance(body.get("task"), dict) or not int(body["task"].get("task_id") or 0):
            raise ValueError("缺少任务参数")
        inp = body["input"] = {"text": task_work.input_text(body["task"]), "images": []}
    if not inp.get("text") and not inp.get("images"):
        raise ValueError("缺少输入内容")
    if kind == "bot" and inp.get("text"):
        inp["text"] = process_html_content(inp["text"])  # 聊天消息里的图片标签换成文字占位
    body["tier"] = body.get("tier") or ("compose" if kind == "compose" else "deep")
    body["thread_id"] = str(body["thread_id"])
    return body


async def create_run(app, payload: Dict[str, Any]) -> Dict[str, Any]:
    """建 Run 并在后台开始（/runs 与 /invoke 共用）。超出每人并发上限抛 OverflowError，run_id 重复抛 ValueError。"""
    rs = st.RunStore(app.state.redis_manager.client)
    userid = payload["user"]["userid"]
    run_id = str(payload.get("run_id") or st.new_run_id())
    if await rs.get(run_id) is not None:  # 先查重：重复的 run_id 不能去动原 Run 占着的名额
        raise ValueError("run_id 已存在")
    if not await rs.user_reserve(userid, run_id):
        raise OverflowError(f"同时运行的任务过多（上限 {st.USER_CONCURRENCY} 个），请稍后再试")
    try:
        resolve = threads.reset if payload.get("reset") else threads.current
        payload["checkpoint_thread"] = await resolve(rs.client, payload["thread_id"])
        run = await rs.create({"id": run_id, "payload": payload})
    except BaseException:
        await rs.user_release(userid, run_id)
        raise
    spawn(app, run["id"])
    return run


@router.post("/runs")
async def runs_create(request: Request, authorization: str = Header(default="")):
    if not _authorized(authorization):
        return _err("unauthorized", "鉴权失败", 401)
    try:
        payload = normalize_payload(await request.json())
        run = await create_run(request.app, payload)
    except OverflowError as e:
        return _err("too_many_runs", str(e), 429)
    except (ValueError, json.JSONDecodeError) as e:
        return _err("invalid_args", str(e))
    return {"ok": True, "data": {"run_id": run["id"], "stream_token": run["stream_token"]}}


@router.get("/runs/{run_id}")
async def runs_get(request: Request, run_id: str, authorization: str = Header(default="")):
    if not _authorized(authorization):
        return _err("unauthorized", "鉴权失败", 401)
    run = await _store(request).get(run_id)
    if run is None:
        return _err("not_found", "Run 不存在或已过期", 404)
    # stream_token 仅回给主程序（插件密钥鉴权），用于刷新页面后重新订阅事件流
    return {"ok": True, "data": {**result_of(run), "stream_token": run.get("stream_token", "")}}


@router.get("/runs/{run_id}/events")
async def runs_events(request: Request, run_id: str, token: str = "", offset: str = "0",
                      last_event_id: str = Header(default="", alias="Last-Event-ID")):
    rs = _store(request)
    run = await rs.get(run_id)
    if run is None or not token or not hmac.compare_digest(token, run.get("stream_token", "")):
        return _err("not_found", "Run 不存在或已过期", 404)
    log = ev.EventLog(rs.client, run_id)
    cursor = last_event_id or offset or "0"

    async def generate():
        nonlocal cursor
        yield "retry: 3000\n\n"
        while True:
            if await request.is_disconnected():
                return
            entries = await log.read(cursor, block_ms=SSE_BLOCK_MS)
            if not entries:
                yield ": ping\n\n"
                current = await rs.get(run_id)
                if current is None or (current["status"] in st.TERMINAL and not await log.read(cursor)):
                    return
                continue
            for eid, event in entries:
                cursor = eid
                yield f"id: {eid}\ndata: {json.dumps(event, ensure_ascii=False)}\n\n"
                if event.get("type") in ev.TERMINAL_EVENTS:
                    return  # 本段结束；resume 后客户端带 offset 重新订阅

    return StreamingResponse(generate(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.post("/runs/{run_id}/cancel")
async def runs_cancel(request: Request, run_id: str, authorization: str = Header(default="")):
    if not _authorized(authorization):
        return _err("unauthorized", "鉴权失败", 401)
    ok = await cancel_run(request.app, run_id)
    if ok is None:
        return _err("not_found", "Run 不存在或已过期", 404)
    return {"ok": True, "data": {"cancelled": ok}}


@router.post("/threads/reset")
async def threads_reset(request: Request, authorization: str = Header(default="")):
    """清空一个会话线程的上下文（聊天里的 :clear 一类指令）。"""
    if not _authorized(authorization):
        return _err("unauthorized", "鉴权失败", 401)
    try:
        thread_id = str((await request.json()).get("thread_id") or "")
    except (AttributeError, json.JSONDecodeError):
        thread_id = ""
    if not thread_id:
        return _err("invalid_args", "缺少 thread_id")
    await threads.reset(request.app.state.redis_manager.client, thread_id)
    return {"ok": True, "data": {}}


async def cancel_run(app, run_id: str) -> Optional[bool]:
    rs = st.RunStore(app.state.redis_manager.client)
    run = await rs.get(run_id)
    if run is None:
        return None
    if run["status"] in st.TERMINAL:
        return False
    await rs.request_cancel(run_id)
    if run["status"] == st.WAITING_CONFIRM and await rs.acquire(run_id):
        # 等待确认中：直接收尾（悬空的工具调用由 Deep Agents 在下一轮自动补齐）
        try:
            from .runner import Segment, next_segment
            seg_id, parent = await next_segment(rs, run)
            seg = Segment(rs.client, run)
            thread_id = run["payload"]["thread_id"]
            items = [ev.resume_of(item["id"], {"status": "cancelled"}) for item in run.get("pending_confirms") or []]
            await seg.emit(ev.RUN_STARTED, threadId=thread_id, runId=seg_id, parentRunId=parent,
                           input={"threadId": thread_id, "runId": seg_id, "resume": items})
            await seg.emit(ev.RUN_ERROR, message="已停止", code=ev.ERROR_CANCELLED)
            await rs.unmark_waiting(run_id)
            run = await rs.update(run_id, status=st.CANCELLED, parts=seg.parts.parts, pending_confirms=[])
            await notify(app, run)
        finally:
            await rs.release(run_id)
    return True


@router.post("/runs/{run_id}/resume")
async def runs_resume(request: Request, run_id: str, authorization: str = Header(default="")):
    if not _authorized(authorization):
        return _err("unauthorized", "鉴权失败", 401)
    try:
        body = await request.json()
    except json.JSONDecodeError:
        return _err("invalid_args", "请求体不是 JSON")
    # AG-UI resume：[{interruptId, status: resolved|cancelled, payload: {approved}}]
    decisions = {}
    for item in body.get("resume") or []:
        if isinstance(item, dict) and item.get("interruptId"):
            approved = item.get("status") == "resolved" and (item.get("payload") or {}).get("approved") is True
            decisions[item["interruptId"]] = "approved" if approved else "rejected"
    if not decisions:
        return _err("invalid_args", "缺少 resume")
    result = await decide(request.app, run_id, decisions, by=body.get("by"))
    if isinstance(result, str):
        return _err("invalid_state", result, 409)
    return {"ok": True, "data": result}


async def decide(app, run_id: str, decisions: Dict[Any, str], by: Any = None):
    """记录确认决定；全部待确认项都有结果后从检查点继续。返回 dict 或错误信息字符串。"""
    rs = st.RunStore(app.state.redis_manager.client)
    if not await rs.acquire(run_id):
        return "该 Run 正在执行"
    resume = None
    try:
        run = await rs.get(run_id)
        if run is None or run["status"] != st.WAITING_CONFIRM:
            return "该 Run 不在等待确认状态"
        pending = run.get("pending_confirms") or []
        ids = {p["id"] for p in pending}
        recorded = dict(run.get("decisions") or {})
        for cid, status in decisions.items():
            if cid in ids and cid not in recorded:
                recorded[cid] = {"status": status, "by": by}
        if not any(cid in ids for cid in decisions):
            return "确认项不存在或已处理"
        await rs.update(run_id, decisions=recorded)
        if len(recorded) < len(ids):
            return {"resumed": False, "remaining": len(ids) - len(recorded)}
        resume = {
            p["interrupt_id"]: {"approved": recorded[p["id"]]["status"] == "approved", **recorded[p["id"]]}
            for p in pending
        }
        await rs.unmark_waiting(run_id)
    finally:
        await rs.release(run_id)
    spawn(app, run_id, resume)
    return {"resumed": True}


async def sweep_expired(app) -> None:
    """周期扫描：等待确认超时的 Run 按"已过期"（视为拒绝）继续执行；删除重置后退役的线程。"""
    while True:
        try:
            await asyncio.sleep(SWEEP_INTERVAL)
            rs = st.RunStore(app.state.redis_manager.client)
            for run_id in await rs.expired_waiting():
                run = await rs.get(run_id)
                if run is None or run["status"] != st.WAITING_CONFIRM:
                    await rs.unmark_waiting(run_id)
                    continue
                undecided = {p["id"]: "expired" for p in run.get("pending_confirms") or []
                             if p["id"] not in (run.get("decisions") or {})}
                await decide(app, run_id, undecided)
            await threads.sweep(rs.client, app.state.checkpointer)
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001
            logger.warning("周期扫描失败：%s", e)
