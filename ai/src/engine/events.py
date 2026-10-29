"""AG-UI 事件：构造、Redis Streams 事件日志、parts 归约与 Markdown 降级渲染。

事件类型对齐 AG-UI（字段 camelCase）。DooTask 扩展走 CUSTOM，name 见 CUSTOM_* 常量。
parts 是前后端共用的消息内容契约（主程序 ai_messages.parts / 聊天 AI 消息），
本模块的 PartsBuilder 与前端协议客户端的归约逻辑一一对应，改动须同步。
"""

import json
import time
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
CUSTOM = "CUSTOM"

TERMINAL_EVENTS = (RUN_FINISHED, RUN_ERROR)

# ---- CUSTOM 扩展名 ----
CUSTOM_CONFIRM_REQUEST = "dootask.confirm_request"    # 危险操作待确认
CUSTOM_CONFIRM_RESOLVED = "dootask.confirm_resolved"  # 确认结果（approved / rejected / expired）
CUSTOM_CARD = "dootask.card"                          # 结果卡片（A2UI）
CUSTOM_PAGE_ACTION = "dootask.page_action"            # 页面操作请求
CUSTOM_RUN_STATUS = "dootask.run_status"              # Run 状态变化（cancelled 等补充信息）

EVENT_TTL = 86400          # 事件流保留 24 小时
EVENT_MAXLEN = 20000       # 单个 Run 事件条数上限（近似裁剪）
TOOL_RESULT_PREVIEW = 600  # parts 中工具结果摘要长度


def make_event(event_type: str, **fields) -> Dict[str, Any]:
    event = {"type": event_type, "timestamp": int(time.time() * 1000)}
    event.update({k: v for k, v in fields.items() if v is not None})
    return event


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
        elif t == REASONING_MESSAGE_START:
            self.parts.append({"type": "reasoning", "id": event["messageId"], "text": ""})
        elif t == REASONING_MESSAGE_CONTENT:
            part = self._find("reasoning", "id", event["messageId"])
            if part is None:
                part = {"type": "reasoning", "id": event["messageId"], "text": ""}
                self.parts.append(part)
            part["text"] += event.get("delta", "")
        elif t == TOOL_CALL_START:
            self.parts.append({
                "type": "tool", "id": event["toolCallId"], "name": event.get("toolCallName", ""),
                "title": event.get("title") or event.get("toolCallName", ""), "args": "", "status": "running",
            })
        elif t == TOOL_CALL_ARGS:
            part = self._find("tool", "id", event["toolCallId"])
            if part is not None:
                part["args"] += event.get("delta", "")
        elif t == TOOL_CALL_END:
            part = self._find("tool", "id", event["toolCallId"])
            if part is not None and event.get("title"):
                part["title"] = event["title"]
            if part is not None and event.get("risk"):
                part["risk"] = event["risk"]
        elif t == TOOL_CALL_RESULT:
            part = self._find("tool", "id", event["toolCallId"])
            if part is not None:
                part["status"] = "error" if event.get("error") else "done"
                content = event.get("content") or ""
                part["result"] = content[:TOOL_RESULT_PREVIEW]
        elif t == STATE_SNAPSHOT:
            todos = (event.get("snapshot") or {}).get("todos")
            if todos is not None:
                part = self._find("step", "type", "step")
                if part is None:
                    self.parts.append({"type": "step", "items": todos})
                else:
                    part["items"] = todos
        elif t == CUSTOM:
            name, value = event.get("name"), event.get("value") or {}
            if name == CUSTOM_CONFIRM_REQUEST:
                self.parts.append({"type": "confirm", "status": "pending", **value})
            elif name == CUSTOM_CONFIRM_RESOLVED:
                part = self._find("confirm", "id", value.get("id"))
                if part is not None:
                    part["status"] = value.get("status", "rejected")
                    if value.get("by"):
                        part["by"] = value["by"]
            elif name == CUSTOM_CARD:
                self.parts.append({"type": "card", **value})
        elif t == RUN_FINISHED or t == RUN_ERROR:
            # 收尾：仍在 running 的工具标为中断
            for part in self.parts:
                if part.get("type") == "tool" and part.get("status") == "running":
                    part["status"] = "error" if t == RUN_ERROR else part["status"]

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


def render_markdown(parts: List[Dict[str, Any]]) -> str:
    """parts → Markdown（旧客户端 /stream、聊天消息纯文本、搜索、通知、转发用）。

    推理块与工具行沿用旧版格式（::: reasoning / <tool-use>），旧客户端可照常折叠显示。
    """
    out: List[str] = []
    for part in parts:
        ptype = part.get("type")
        if ptype == "text":
            out.append(part.get("text", ""))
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
