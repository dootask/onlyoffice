"""AG-UI 事件：构造、Redis Streams 事件日志、parts 归约与 Markdown 降级渲染。

事件类型与字段对齐 AG-UI（docs.ag-ui.com，字段 camelCase），非规范字段一律放 metadata：
- 确认 = interrupt：RUN_FINISHED.outcome = {type: interrupt, interrupts: [...]}；恢复是新的一段，
  RUN_STARTED.input.resume 带上各确认项的结果；取消 = RUN_ERROR(code=cancelled)
- 计划、卡片 = ACTIVITY_SNAPSHOT（activityType: plan / dootask.card），在时间线固定位置原地更新
- 仅页面操作等 DooTask 自有扩展走 CUSTOM
parts 是前后端共用的消息内容契约（主程序 ai_messages.parts / 聊天 AI 消息），
本模块的 PartsBuilder 与前端协议客户端的归约逻辑一一对应，改动须同步。
"""

import json
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

# ---- AG-UI 事件类型 ----
RUN_STARTED = "RUN_STARTED"
RUN_FINISHED = "RUN_FINISHED"
RUN_ERROR = "RUN_ERROR"
TEXT_MESSAGE_START = "TEXT_MESSAGE_START"
TEXT_MESSAGE_CONTENT = "TEXT_MESSAGE_CONTENT"
TEXT_MESSAGE_END = "TEXT_MESSAGE_END"
REASONING_START = "REASONING_START"
REASONING_MESSAGE_START = "REASONING_MESSAGE_START"
REASONING_MESSAGE_CONTENT = "REASONING_MESSAGE_CONTENT"
REASONING_MESSAGE_END = "REASONING_MESSAGE_END"
REASONING_END = "REASONING_END"
TOOL_CALL_START = "TOOL_CALL_START"
TOOL_CALL_ARGS = "TOOL_CALL_ARGS"
TOOL_CALL_END = "TOOL_CALL_END"
TOOL_CALL_RESULT = "TOOL_CALL_RESULT"
STEP_STARTED = "STEP_STARTED"
STEP_FINISHED = "STEP_FINISHED"
STATE_SNAPSHOT = "STATE_SNAPSHOT"
STATE_DELTA = "STATE_DELTA"
ACTIVITY_SNAPSHOT = "ACTIVITY_SNAPSHOT"
CUSTOM = "CUSTOM"

TERMINAL_EVENTS = (RUN_FINISHED, RUN_ERROR)

# ---- ACTIVITY 类型 / CUSTOM 扩展名 ----
ACTIVITY_PLAN = "plan"                                # 计划（Deep Agents 待办清单）
ACTIVITY_CARD = "dootask.card"                        # 结果卡片（DooTask 卡片目录）
CUSTOM_PAGE_ACTION = "dootask.page_action"            # 页面操作请求

ERROR_CANCELLED = "cancelled"                         # RUN_ERROR.code：用户停止

# 确认的应答格式（interrupt.responseSchema）
CONFIRM_RESPONSE_SCHEMA = {
    "type": "object",
    "properties": {"approved": {"type": "boolean"}},
    "required": ["approved"],
}

EVENT_TTL = 86400          # 事件流保留 24 小时
EVENT_MAXLEN = 20000       # 单个 Run 事件条数上限（近似裁剪）
TOOL_RESULT_PREVIEW = 600  # parts 中工具结果摘要长度


def make_event(event_type: str, **fields) -> Dict[str, Any]:
    event = {"type": event_type, "timestamp": int(time.time() * 1000)}
    event.update({k: v for k, v in fields.items() if v is not None})
    if isinstance(event.get("metadata"), dict):
        event["metadata"] = {k: v for k, v in event["metadata"].items() if v is not None} or None
        if event["metadata"] is None:
            del event["metadata"]
    return event


def _iso(ts: int) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _epoch(value: Any) -> int:
    try:
        return int(datetime.strptime(str(value), "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).timestamp())
    except ValueError:
        return 0


def interrupt_of(confirm: Dict[str, Any]) -> Dict[str, Any]:
    """待确认项 → AG-UI interrupt（id 即工具调用 id）。"""
    return {
        "id": confirm["id"],
        "reason": "confirmation",
        "message": confirm.get("summary") or "",
        "toolCallId": confirm["id"],
        "responseSchema": CONFIRM_RESPONSE_SCHEMA,
        "expiresAt": _iso(confirm["expires_at"]) if confirm.get("expires_at") else None,
        "metadata": {"command": confirm.get("command"), "risk": confirm.get("risk"), "targets": confirm.get("targets") or []},
    }


def resume_of(confirm_id: str, decision: Dict[str, Any]) -> Dict[str, Any]:
    """确认结果 → AG-UI resume 项。status：approved / rejected / expired / cancelled。"""
    status = decision.get("status") or "rejected"
    if status == "cancelled":
        return {"interruptId": confirm_id, "status": "cancelled"}
    return {
        "interruptId": confirm_id, "status": "resolved",
        "payload": {"approved": status == "approved"},
        "metadata": {k: v for k, v in {"status": status, "by": decision.get("by")}.items() if v},
    }


# ---------------------------------------------------------------------------
# 事件日志（Redis Streams）：条目 ID 即偏移量，SSE 的 id 与续传 offset 都用它
# ---------------------------------------------------------------------------

def _stream_key(run_id: str) -> str:
    return f"dootask_ai:run:{run_id}:events"


class EventLog:
    def __init__(self, client, run_id: str):
        self.client = client
        self.run_id = run_id
        self.key = _stream_key(run_id)

    async def append(self, event: Dict[str, Any]) -> str:
        offset = await self.client.xadd(
            self.key, {"e": json.dumps(event, ensure_ascii=False)},
            maxlen=EVENT_MAXLEN, approximate=True,
        )
        await self.client.expire(self.key, EVENT_TTL)
        return offset

    async def read(self, offset: str = "0", block_ms: int = 0, count: int = 500) -> List[Tuple[str, Dict[str, Any]]]:
        """读取 offset 之后的事件；block_ms>0 时无新事件则阻塞等待。"""
        offset = offset or "0"
        if block_ms > 0:
            res = await self.client.xread({self.key: offset}, count=count, block=block_ms)
            entries = res[0][1] if res else []
        else:
            entries = await self.client.xrange(self.key, min=f"({offset}" if offset != "0" else "-", count=count)
        return [(eid, json.loads(fields["e"])) for eid, fields in entries]

    async def all(self) -> List[Dict[str, Any]]:
        entries = await self.client.xrange(self.key)
        return [json.loads(fields["e"]) for _, fields in entries]


# ---------------------------------------------------------------------------
# parts 归约
# ---------------------------------------------------------------------------

class PartsBuilder:
    """把事件流归约为 parts 数组（text / reasoning / tool / step / confirm / card）。"""

    def __init__(self, parts: Optional[List[Dict[str, Any]]] = None):
        self.parts: List[Dict[str, Any]] = parts or []

    def _find(self, ptype: str, key: str, value: Any) -> Optional[Dict[str, Any]]:
        for part in reversed(self.parts):
            if part.get("type") == ptype and part.get(key) == value:
                return part
        return None

    def apply(self, event: Dict[str, Any]) -> None:
        t = event.get("type")
        if t == TEXT_MESSAGE_START:
            self.parts.append({"type": "text", "id": event["messageId"], "text": ""})
        elif t == TEXT_MESSAGE_CONTENT:
            part = self._find("text", "id", event["messageId"])
            if part is None:
                part = {"type": "text", "id": event["messageId"], "text": ""}
                self.parts.append(part)
            part["text"] += event.get("delta", "")
        elif t == REASONING_START:
            self.parts.append({"type": "reasoning", "id": event["messageId"], "text": "",
                               "started_at": event.get("timestamp")})
        elif t == REASONING_END:
            part = self._find("reasoning", "id", event["messageId"])
            if part is not None:
                part["ended_at"] = event.get("timestamp")
        elif t == REASONING_MESSAGE_CONTENT:
            part = self._find("reasoning", "id", event["messageId"])
            if part is None:
                part = {"type": "reasoning", "id": event["messageId"], "text": ""}
                self.parts.append(part)
            part["text"] += event.get("delta", "")
        elif t == TOOL_CALL_START:
            self.parts.append({
                "type": "tool", "id": event["toolCallId"], "name": event.get("toolCallName", ""),
                "title": event.get("toolCallName", ""), "args": "", "status": "running",
                "started_at": event.get("timestamp"),
            })
        elif t == TOOL_CALL_ARGS:
            part = self._find("tool", "id", event["toolCallId"])
            if part is not None:
                part["args"] += event.get("delta", "")
        elif t == TOOL_CALL_END:
            part = self._find("tool", "id", event["toolCallId"])
            meta = event.get("metadata") or {}
            if part is not None and meta.get("title"):
                part["title"] = meta["title"]
            if part is not None and meta.get("risk"):
                part["risk"] = meta["risk"]
        elif t == TOOL_CALL_RESULT:
            part = self._find("tool", "id", event["toolCallId"])
            if part is not None:
                part["status"] = "error" if (event.get("metadata") or {}).get("error") else "done"
                content = event.get("content") or ""
                part["result"] = content[:TOOL_RESULT_PREVIEW]
        elif t == ACTIVITY_SNAPSHOT:
            content = event.get("content") or {}
            if event.get("activityType") == ACTIVITY_PLAN:
                part = self._find("step", "id", event["messageId"])
                if part is None:
                    self.parts.append({"type": "step", "id": event["messageId"], "items": content.get("todos") or []})
                else:
                    part["items"] = content.get("todos") or []
            elif event.get("activityType") == ACTIVITY_CARD:
                part = self._find("card", "id", event["messageId"])
                if part is None:
                    self.parts.append({"type": "card", **content, "id": event["messageId"]})
                else:
                    part.update(content)
        elif t == RUN_STARTED:
            for item in ((event.get("input") or {}).get("resume") or []):
                part = self._find("confirm", "id", item.get("interruptId"))
                if part is None:
                    continue
                meta = item.get("metadata") or {}
                if item.get("status") == "cancelled":
                    part["status"] = "rejected"
                else:
                    part["status"] = meta.get("status") or ("approved" if (item.get("payload") or {}).get("approved") else "rejected")
                if meta.get("by"):
                    part["by"] = meta["by"]
        elif t == RUN_FINISHED:
            outcome = event.get("outcome") or {}
            if outcome.get("type") == "interrupt":
                for item in outcome.get("interrupts") or []:
                    if item.get("reason") != "confirmation" or self._find("confirm", "id", item.get("id")):
                        continue
                    meta = item.get("metadata") or {}
                    self.parts.append({
                        "type": "confirm", "id": item["id"], "status": "pending", "summary": item.get("message") or "",
                        "command": meta.get("command"), "risk": meta.get("risk"), "targets": meta.get("targets") or [],
                        "expires_at": _epoch(item.get("expiresAt")) if item.get("expiresAt") else None,
                    })
        elif t == RUN_ERROR:
            # 收尾：仍在 running 的工具标为中断
            for part in self.parts:
                if part.get("type") == "tool" and part.get("status") == "running":
                    part["status"] = "error"

    def text(self) -> str:
        """仅正文（用于标题生成、搜索等）。"""
        return "".join(p["text"] for p in self.parts if p.get("type") == "text")


_CONFIRM_STATUS_TEXT = {
    "pending": "需要确认：{summary}，请在新版客户端中操作",
    "approved": "已确认：{summary}",
    "rejected": "已拒绝：{summary}",
    "expired": "确认已过期：{summary}",
}


# 结果已由其他 part 呈现的工具（如卡片），不再输出工具行
_HIDDEN_TOOLS = {"show_card"}


def render_markdown(parts: List[Dict[str, Any]], final: bool = False) -> str:
    """parts → Markdown 降级文本。

    - 生成过程（旧客户端 /stream）：推理块与工具行沿用旧版格式（::: reasoning / <tool-use>），旧客户端照常折叠显示
    - final=True（最终写回的正文，供搜索、通知、转发、旧客户端看结果）：只留正文、卡片降级内容与确认结果，
      不含推理、工具行与计划
    """
    out: List[str] = []
    for part in parts:
        ptype = part.get("type")
        if ptype == "text":
            out.append(part.get("text", ""))
        elif final and ptype in ("reasoning", "tool", "step"):
            continue
        elif ptype == "reasoning":
            if part.get("text"):
                out.append(f"::: reasoning\n{part['text']}\n:::\n\n")
        elif ptype == "tool":
            if part.get("name") in _HIDDEN_TOOLS:
                continue
            out.append(f"\n> <tool-use>Tool: {part.get('title') or part.get('name')}</tool-use>\n\n")
        elif ptype == "step":
            lines = []
            for item in part.get("items") or []:
                mark = "x" if item.get("status") == "completed" else " "
                lines.append(f"- [{mark}] {item.get('content', '')}")
            if lines:
                out.append("\n".join(lines) + "\n\n")
        elif ptype == "confirm":
            tpl = _CONFIRM_STATUS_TEXT.get(part.get("status"), _CONFIRM_STATUS_TEXT["pending"])
            out.append("\n> " + tpl.format(summary=part.get("summary", "")) + "\n\n")
        elif ptype == "card":
            fallback = part.get("fallback")
            if fallback:
                out.append(f"\n{fallback}\n\n")
    return "".join(out).strip("\n")
