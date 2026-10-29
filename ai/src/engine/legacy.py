"""旧接口适配层：/chat、/stream、/invoke/*。

- /chat（聊天机器人）：入参不变，内部立即创建 Run（kind=bot），不再等客户端连上才开始生成
- /stream/{msg_id}/{key}：把新事件流渲染成 Markdown，转成旧客户端认识的 replace / append / done
- /invoke/auth + /invoke/stream：旧主程序的 AI 助手与嵌入式生成入口，同样转成 Run
旧主程序普及新版、旧客户端基本淘汰后下线。
"""

import asyncio
import hashlib
import json
import logging
import random
import string
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, Header, Request
from fastapi.responses import JSONResponse, StreamingResponse
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage

from helper.config import CLEAR_COMMANDS
from helper.invoke import parse_context
from helper.request import RequestClient
from helper.utils import json_content, json_empty, json_error, process_html_content

from . import events as ev
from .api import create_run
from .events import EventLog, PartsBuilder, render_markdown

logger = logging.getLogger("ai")

router = APIRouter()

LEGACY_TTL = 86400
SSE_BLOCK_MS = 15000


def _rand(n: int) -> str:
    return "".join(random.choices(string.ascii_letters + string.digits, k=n))


async def _params(request: Request) -> Dict[str, Any]:
    if request.method == "GET":
        return dict(request.query_params)
    return dict(await request.form())


def _int(value: Any, default: int = 0) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _legacy_key(kind: str, key: str) -> str:
    return f"dootask_ai:legacy:{kind}:{key}"


# ---------------------------------------------------------------------------
# 事件流 → 旧 SSE（replace / append / done）
# ---------------------------------------------------------------------------

async def legacy_sse(client, run_id: str, sse_id: str):
    log = EventLog(client, run_id)
    builder = PartsBuilder()
    cursor, sent = "0", ""
    while True:
        entries = await log.read(cursor, block_ms=SSE_BLOCK_MS)
        if not entries:
            yield ": ping\n\n"
            continue
        terminal: Optional[Dict[str, Any]] = None
        for eid, event in entries:
            cursor = eid
            builder.apply(event)
            if event.get("type") in ev.TERMINAL_EVENTS:
                terminal = event
        text = render_markdown(builder.parts)
        if terminal is not None and terminal.get("type") == ev.RUN_ERROR and terminal.get("code") != ev.ERROR_CANCELLED:
            text = (text + "\n\n" if text else "") + (terminal.get("message") or "运行失败")
        if text != sent:
            if sent and text.startswith(sent):
                yield f"id: {sse_id}\nevent: append\ndata: {json_content(text[len(sent):])}\n\n"
            else:
                yield f"id: {sse_id}\nevent: replace\ndata: {json_content(text)}\n\n"
            sent = text
        if terminal is not None:
            yield f"id: {sse_id}\nevent: done\ndata: {json_empty()}\n\n"
            return


def _sse_error(sse_id: str, message: str) -> StreamingResponse:
    async def gen():
        yield f"id: {sse_id}\nevent: done\ndata: {json_error(message)}\n\n"
    return StreamingResponse(gen(), media_type="text/event-stream")


# ---------------------------------------------------------------------------
# /chat + /stream（聊天机器人）
# ---------------------------------------------------------------------------

def _history_from_before_text(before_text: Any) -> List[Dict[str, str]]:
    if not before_text:
        return []
    if isinstance(before_text, str):
        before_text = [before_text]
    out = []
    for item in before_text:
        if isinstance(item, str) and item:
            out.append({"role": "user", "content": item})
    return out


@router.api_route("/chat", methods=["GET", "POST"])
async def chat(request: Request):
    params = await _params(request)
    text = params.get("text")
    token = params.get("token")
    version = params.get("version")
    dialog_id = _int(params.get("dialog_id"))
    msg_id = _int(params.get("msg_id"))
    msg_uid = _int(params.get("msg_uid"))
    bot_uid = _int(params.get("bot_uid"))
    if not all([text, token, dialog_id, msg_uid, bot_uid, version]):
        return JSONResponse(content={"code": 400, "error": "Parameter error"}, status_code=200)
    try:
        extras = json.loads(params.get("extras") or "{}")
    except json.JSONDecodeError:
        return JSONResponse(content={"code": 400, "error": "Invalid extras parameter"}, status_code=200)

    model = {
        "type": extras.get("model_type", "openai"),
        "name": extras.get("model_name"),
        "api_key": extras.get("api_key"),
        "base_url": extras.get("base_url"),
        "agency": extras.get("agency"),
        "temperature": extras.get("temperature", 0.7),
        "max_tokens": extras.get("max_tokens", 0),
        "thinking": extras.get("thinking", 0),
        "thinking_effort": extras.get("thinking_effort"),
        "context_limit": extras.get("context_limit", 0),
    }
    server_url = extras.get("server_url")
    if not all([model["name"], model["api_key"], server_url]):
        return JSONResponse(content={"code": 400, "error": "Parameter error in extras"}, status_code=200)

    request_client = RequestClient(server_url, version, token, dialog_id)
    thread_id = f"bot:{dialog_id}:{msg_uid}:{extras.get('context_key', '')}"

    if text in CLEAR_COMMANDS:
        checkpointer = getattr(request.app.state, "checkpointer", None)
        if checkpointer is not None:
            await checkpointer.adelete_thread(thread_id)
        asyncio.ensure_future(request_client.call({"notice": "上下文已清空", "silence": "yes", "source": "ai"}, action="notice"))
        return JSONResponse(content={"code": 200, "data": {"desc": "Context cleared"}}, status_code=200)

    send_id = await request_client.call({
        "text": "...", "text_type": "md", "silence": "yes", "reply_id": msg_id, "reply_check": "yes",
    })
    if not send_id:
        return JSONResponse(content={"code": 400, "error": "Send message failed"}, status_code=200)

    user_token = params.get("msg_user[token]") or token
    payload = {
        "thread_id": thread_id,
        "kind": "bot",
        "model": model,
        "user": {"userid": msg_uid, "token": user_token},
        "system": extras.get("system_message") or "",
        "input": {"text": process_html_content(text)},
        "history": _history_from_before_text(extras.get("before_text")),
        "reset": bool(_int(extras.get("before_clear"))),
        "locale": extras.get("locale", "zh"),
        "rag_enabled": 1,
        "bot": {"dialog_id": dialog_id, "update_id": send_id, "server_url": server_url,
                "version": version, "token": token},
    }
    if extras.get("callback_url"):
        # 新版主程序：结果 parts 回调写入聊天消息，供新客户端渲染步骤、确认卡
        payload["callback"] = {"url": extras["callback_url"], "meta": {
            "type": "bot", "dialog_id": dialog_id, "msg_id": send_id, "initiator": msg_uid, "bot_uid": bot_uid,
        }}
    stream_key = _rand(8)
    try:
        run = await create_run(request.app, _normalize_bot(payload))
    except (OverflowError, ValueError) as e:
        await request_client.call({"update_id": send_id, "update_mark": "no", "text": str(e), "text_type": "md", "silence": "yes"})
        return JSONResponse(content={"code": 400, "error": str(e)}, status_code=200)

    client = request.app.state.redis_manager.client
    await client.set(_legacy_key("stream", str(send_id)), json.dumps({"run_id": run["id"], "key": stream_key}), ex=LEGACY_TTL)
    asyncio.create_task(request_client.call({
        "userid": msg_uid, "stream_url": f"/stream/{send_id}/{stream_key}", "source": "ai",
    }, action="stream"))
    return JSONResponse(content={"code": 200, "data": {"id": send_id, "key": stream_key, "run_id": run["id"]}}, status_code=200)


def _normalize_bot(payload: Dict[str, Any]) -> Dict[str, Any]:
    from .api import normalize_payload
    return normalize_payload(payload)


@router.get("/stream/{msg_id}/{stream_key}")
async def stream(request: Request, msg_id: str, stream_key: str):
    raw = await request.app.state.redis_manager.client.get(_legacy_key("stream", msg_id))
    if not raw:
        return _sse_error(msg_id, "No such ID")
    info = json.loads(raw)
    if not stream_key or stream_key != info.get("key"):
        return _sse_error(msg_id, "Invalid key")
    return StreamingResponse(legacy_sse(request.app.state.redis_manager.client, info["run_id"], msg_id),
                             media_type="text/event-stream")


async def write_back(app, run: Dict[str, Any], result: Dict[str, Any]) -> None:
    """聊天机器人：把结果写回那条聊天消息（沿用 update_id 机制）。"""
    bot = run["payload"].get("bot") or {}
    text = result["text"]
    if result["status"] == "error" and result.get("error"):
        text = (text + "\n\n" if text else "") + result["error"]
    client = RequestClient(bot.get("server_url"), bot.get("version"), bot.get("token"), bot.get("dialog_id"))
    await client.call({
        "update_id": bot["update_id"], "update_mark": "no",
        "text": text or "...", "text_type": "md", "silence": "yes",
    })


# ---------------------------------------------------------------------------
# /invoke（旧主程序的 AI 助手 / 嵌入式生成）
# ---------------------------------------------------------------------------

def _split_context(messages: List[Any]) -> Tuple[str, List[Dict[str, Any]], Dict[str, Any]]:
    """完整上下文 → (系统提示, 历史, 本轮输入)。"""
    system = ""
    if messages and isinstance(messages[0], SystemMessage):
        system = str(messages[0].content)
        messages = messages[1:]
    last = messages[-1] if messages else None
    history = []
    for msg in messages[:-1]:
        content = msg.content if isinstance(msg.content, str) else _text_of(msg.content)
        if isinstance(msg, AIMessage):
            history.append({"role": "assistant", "content": content})
        elif isinstance(msg, HumanMessage):
            history.append({"role": "user", "content": content})
    inp: Dict[str, Any] = {"text": "", "images": []}
    if last is not None:
        if isinstance(last.content, list):
            inp["text"] = _text_of(last.content)
            for block in last.content:
                if isinstance(block, dict) and block.get("type") == "image_url":
                    url = (block.get("image_url") or {}).get("url") if isinstance(block.get("image_url"), dict) else block.get("image_url")
                    if url:
                        inp["images"].append(url)
        else:
            inp["text"] = str(last.content)
    return system, history, inp


def _text_of(content: List[Any]) -> str:
    return "".join(b.get("text", "") if isinstance(b, dict) and b.get("type") == "text" else (b if isinstance(b, str) else "")
                   for b in content)


@router.api_route("/invoke/auth", methods=["GET", "POST"])
async def invoke_auth(request: Request, token: str = Header(..., alias="Authorization")):
    params = await _params(request)
    context = parse_context(params.get("context"))
    if not context or not params.get("api_key"):
        return JSONResponse(content={"code": 400, "error": "Parameter error"}, status_code=200)
    user_token = (token or "").removeprefix("Bearer ").strip()
    system, history, inp = _split_context(context)
    stream_key = _rand(12)
    doo_enabled = bool(_int(params.get("doo_enabled")))
    payload = {
        "thread_id": f"invoke:{stream_key}",
        "kind": "chat" if doo_enabled else "compose",
        "model": {
            "type": params.get("model_type", "openai"), "name": params.get("model_name"),
            "api_key": params.get("api_key"), "base_url": params.get("base_url"), "agency": params.get("agency"),
            "temperature": params.get("temperature", 0.7), "max_tokens": _int(params.get("max_tokens")),
            "thinking": _int(params.get("thinking")), "thinking_effort": params.get("thinking_effort") or None,
            "context_limit": _int(params.get("context_limit")),
        },
        # 旧接口不带 userid，用 token 摘要作并发计数键
        "user": {"userid": "t" + hashlib.sha1(user_token.encode()).hexdigest()[:12], "token": user_token},
        "system": system,
        "history": history,
        "input": inp,
        "fd": _int(params.get("fd")),
        "locale": params.get("locale", "zh"),
        "rag_enabled": _int(params.get("rag_enabled"), 1),
    }
    from .api import normalize_payload
    try:
        payload = normalize_payload(payload)
    except ValueError as e:
        return JSONResponse(content={"code": 400, "error": str(e)}, status_code=200)
    await request.app.state.redis_manager.client.set(
        _legacy_key("invoke", stream_key), json.dumps(payload, ensure_ascii=False), ex=LEGACY_TTL)
    return JSONResponse(content={"code": 200, "data": {"stream_key": stream_key, "stream_url": f"/invoke/stream/{stream_key}"}})


@router.api_route("/invoke/stream/{stream_key}", methods=["GET", "POST"])
async def invoke_stream(request: Request, stream_key: str):
    client = request.app.state.redis_manager.client
    raw = await client.get(_legacy_key("invoke", stream_key))
    if not raw:
        return _sse_error(stream_key, "No such ID")
    info = json.loads(raw)
    run_id = info.get("_run_id")
    if not run_id:
        # 旧行为：连上才开始；同一 stream_key 只建一次 Run
        if not await client.set(_legacy_key("invoke_lock", stream_key), "1", ex=LEGACY_TTL, nx=True):
            return _sse_error(stream_key, "Stream is processing")
        try:
            run = await create_run(request.app, info)
        except (OverflowError, ValueError) as e:
            return _sse_error(stream_key, str(e))
        run_id = run["id"]
        info["_run_id"] = run_id
        await client.set(_legacy_key("invoke", stream_key), json.dumps(info, ensure_ascii=False), ex=LEGACY_TTL)
    return StreamingResponse(legacy_sse(client, run_id, stream_key), media_type="text/event-stream")
