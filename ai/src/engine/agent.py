"""按档位组装 Agent。

- deep：create_deep_agent（规划、虚拟文件空间转存大结果、自动压缩、子 Agent），工具 = doo + 结果卡片 + 帮助文档 + 外部 MCP；带员工配置时按技能裁剪（skills.py）
- compose：单次模型调用，不开放工具，无检查点
"""

import logging
from typing import Any, Dict, List, Optional, Tuple

from langchain.agents import create_agent
from langchain.agents.middleware import TodoListMiddleware, ToolCallLimitMiddleware
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage

from helper.config import DEFAULT_MODELS, MAIN_SERVER_URL
from helper.image import load_image
from helper.utils import get_model_instance

from .cards import ASSISTANT_PRESET, ProposeRoutineTool, ShowCardTool, describe_show_card
from . import memory
from .doo import DooTool, describe_tool
from .prompts import build_system_prompt, page_context_text
from .skills import change_note, toolset_of
from .task_work import SubmitTaskTool

logger = logging.getLogger("ai")

TOOL_CALL_RUN_LIMIT = 30


class CapabilityError(Exception):
    """模型不具备所需能力（不做降级，直接提示用户换模型）。"""


def model_capability(model_type: str, model_name: str) -> Dict[str, bool]:
    """查插件模型表；不在表里的自定义模型视为支持，交由模型接口自行报错。"""
    for item in DEFAULT_MODELS.get(model_type) or []:
        if item.get("id") == model_name:
            return {"tools": item.get("support_mcp", True) is not False, "vision": item.get("support_vision", True) is not False}
    return {"tools": True, "vision": True}


def _model(cfg: Dict[str, Any]):
    return get_model_instance(
        model_type=cfg["type"],
        model_name=cfg["name"],
        api_key=cfg.get("api_key"),
        base_url=cfg.get("base_url"),
        agency=cfg.get("agency"),
        temperature=float(cfg.get("temperature", 0.7)),
        max_tokens=int(cfg.get("max_tokens") or 0),
        thinking=int(cfg.get("thinking") or 0),
        thinking_effort=cfg.get("thinking_effort"),
        streaming=True,
    )


async def _tools(payload: Dict[str, Any], rag_enabled: bool) -> List[Any]:
    user = payload.get("user") or {}
    kind = payload.get("kind") or "chat"
    toolset = toolset_of(payload)
    mode = payload.get("mode") or "auto"
    background = kind in ("proactive", "task")
    read_only = background or mode == "ro"
    subtask_of = int((payload.get("task") or {}).get("task_id") or 0) if kind == "task" else 0
    tools: List[Any] = [DooTool(
        description=describe_tool(toolset, read_only=background, subtask_of=subtask_of, mode=mode),
        toolset=toolset,
        read_only=read_only,
        subtask_of=subtask_of,
        mode=mode,
        token=user.get("token") or "",
        session_fd=int(payload.get("fd") or 0),  # 浮窗里提问才带，主程序已核对是本人的连接
        server=MAIN_SERVER_URL,
    )]
    if not background and (toolset is None or toolset.cards):
        allowed_cards = toolset.cards if toolset is not None else None
        tools.append(ShowCardTool(
            description=describe_show_card(allowed_cards),
            allowed_cards=allowed_cards,
        ))  # 只读模式也给：卡片上的操作要用户自己点
    if kind == "task":
        tools.append(SubmitTaskTool())
    if kind == "bot" and (payload.get("employee") or {}).get("preset") == ASSISTANT_PRESET:
        tools.append(ProposeRoutineTool())
    if memory.payload_allows(payload):
        tools.append(memory.RememberTool(
            server=MAIN_SERVER_URL,
            token=user.get("token") or "",
            employee=int((payload.get("employee") or {}).get("userid") or 0),
        ))
    if rag_enabled and (toolset is None or toolset.help_docs):
        from helper.tools import SearchHelpDocsTool
        tools.append(SearchHelpDocsTool(log_context={
            "server_url": MAIN_SERVER_URL,
            "token": user.get("token") or "",
            "dialog_id": (payload.get("bot") or {}).get("dialog_id", 0),
            "context_key": payload.get("thread_id", ""),
            "source": "bot" if kind == "bot" else "assistant",
        }))
    if read_only:
        return tools  # 外部 MCP 分不清读写，主动运行、任务运行和只读模式不给
    # 管理员自接的外部 MCP 服务器
    try:
        from helper.mcp import load_mcp_tools_for_model
        if toolset is None or toolset.mcp_ids != frozenset():
            server_ids = toolset.mcp_ids if toolset else None
            tools.extend(await load_mcp_tools_for_model(payload["model"]["name"], server_ids))
    except Exception as e:  # noqa: BLE001
        logger.warning("外部 MCP 工具加载失败：%s", e)
    return tools


def build_agent(payload: Dict[str, Any], tools: List[Any], *, checkpointer, rag_enabled: bool):
    tier = payload.get("tier") or "deep"
    model = _model(payload["model"])
    system_prompt = build_system_prompt(payload, rag_enabled=rag_enabled and tier != "compose")
    if tier == "compose":
        return create_agent(model, [], system_prompt=system_prompt)

    from deepagents import create_deep_agent
    return create_deep_agent(
        model,
        tools,
        system_prompt=system_prompt,
        middleware=[
            TodoListMiddleware(),
            ToolCallLimitMiddleware(run_limit=TOOL_CALL_RUN_LIMIT),
        ],
        checkpointer=checkpointer,
    )


async def prepare(payload: Dict[str, Any], *, checkpointer, rag_enabled: bool) -> Tuple[Any, Dict[str, Any]]:
    """校验能力并组装 Agent，返回 (graph, config)。"""
    tier = payload.get("tier") or "deep"
    cfg = payload["model"]
    cap = model_capability(cfg["type"], cfg["name"])
    if tier != "compose" and not cap["tools"]:
        raise CapabilityError("当前模型不支持工具调用，无法使用 AI 助手，请换用其他模型")
    if (payload.get("input") or {}).get("images") and not cap["vision"]:
        raise CapabilityError("当前模型不支持图片，请换用其他模型")

    tools = await _tools(payload, rag_enabled) if tier != "compose" else []
    graph = build_agent(payload, tools, checkpointer=checkpointer if tier != "compose" else None, rag_enabled=rag_enabled)
    config = {"configurable": {"thread_id": payload["checkpoint_thread"]}, "recursion_limit": 200}
    return graph, config


def _history_messages(history: Optional[List[Dict[str, Any]]]) -> List[BaseMessage]:
    out: List[BaseMessage] = []
    for item in history or []:
        content = item.get("content") if isinstance(item, dict) else None
        if not content:
            continue
        if item.get("role") == "assistant":
            out.append(AIMessage(content=content))
        else:
            out.append(HumanMessage(content=content))
    return out


async def build_input(payload: Dict[str, Any], graph, config: Dict[str, Any], *, checkpointer) -> Dict[str, Any]:
    """本轮输入。线程没有检查点（新会话、旧会话迁移、检查点过期）时用主程序给的历史播种。"""
    tier = payload.get("tier") or "deep"
    inp = payload.get("input") or {}
    text = inp.get("text") or ""
    page = page_context_text(payload.get("page_context"))
    if page:
        text = f"{page}\n\n{text}"

    previous: List[BaseMessage] = []
    if tier != "compose" and checkpointer is not None:
        state = await graph.aget_state(config)
        previous = (state.values.get("messages") or []) if state else []

    # 每轮输入都记下当时的技能，下一轮据此知道有没有被调整
    meta: Dict[str, Any] = {}
    toolset = toolset_of(payload)
    if toolset:
        meta["skills"] = sorted(str(key) for key in payload["employee"].get("skills") or [])
        last = next((m for m in reversed(previous) if isinstance(m, HumanMessage)), None)
        if last is not None and last.additional_kwargs.get("skills") != meta["skills"]:
            text = f"{change_note(toolset)}\n\n{text}"

    # 上一问之后主动发过的消息：没有检查点时历史播种已经带着，有检查点时放在本轮输入前面
    context = str(payload.get("proactive_context") or "").strip()
    if context and previous:
        text = f"[你在用户这次提问之前主动发给他的消息：\n{context}\n]\n\n{text}"

    content: Any = text
    images = inp.get("images") or []
    if images:
        token = (payload.get("user") or {}).get("token") or ""
        blocks: List[Dict[str, Any]] = [{"type": "text", "text": text}] if text else []
        for src in images[:10]:
            url = await load_image(src, token)
            if url:
                blocks.append({"type": "image_url", "image_url": {"url": url}})
        content = blocks

    messages: List[BaseMessage] = []
    if not previous:
        messages.extend(_history_messages(payload.get("history")))
    messages.append(HumanMessage(content=content, additional_kwargs=meta))
    return {"messages": messages}
