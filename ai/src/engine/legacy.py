"""/invoke/*：主程序 AI 助手与嵌入式生成的流式入口，转成 Run 后按 Markdown 渲染成 replace / append / done。"""

import hashlib
import json
import random
import string
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, Header, Request
from fastapi.responses import JSONResponse, StreamingResponse
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage

from helper.config import MAIN_SERVER_URL
from helper.invoke import parse_context
from helper.utils import json_content, json_empty, json_error

from . import events as ev
from .api import create_run
from .events import EventLog, PartsBuilder, render_markdown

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
# /invoke（主程序的 AI 助手 / 嵌入式生成）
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


def _usage_callback(params: Dict[str, Any]) -> Dict[str, Any]:
    """运行结束时回调主程序记用量。参数来自调用方，所以地址固定、类型只能是 usage，不会动到会话消息。"""
    return {
        "url": f"{MAIN_SERVER_URL.rstrip('/')}/api/assistant/run/callback",
        "meta": {"type": "usage", "feature": "invoke", "employee": 0, "initiator": _int(params.get("userid"))},
    }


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
        "callback": _usage_callback(params),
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
