"""结果卡片（A2UI 思路）：Agent 用 show_card 声明一张卡片，前端只用登记过的组件渲染。

卡片目录：
- batch_preview 批量预览：将要创建的多个任务，用户可逐条勾选、改名后「全部创建」，由客户端调用建任务接口

任务列表不再走卡片：模型在正文里按约定格式写任务链接列表，客户端边生成边渲染（见 prompts.py 输出规范）；
历史数据里的 task_list 卡片仍由客户端渲染。

确认卡由 doo 的强制确认流程产生（dootask.confirm_request），不经此工具。
卡片 part：{type: card, id, card, title, data, fallback}；fallback 是 Markdown 降级（旧客户端、通知、搜索）。
"""

import logging
from typing import Annotated, Any, Dict, List, Literal, Optional, Type

from langchain_core.tools import BaseTool, InjectedToolCallId
from pydantic import BaseModel, ConfigDict, Field

logger = logging.getLogger("ai")

MAX_ITEMS = 50


class PreviewTask(BaseModel):
    name: str = Field(description="任务名称")
    content: Optional[str] = Field(default=None, description="任务描述（可选）")
    owner: Optional[List[int]] = Field(default=None, description="负责人用户 ID 列表（可选，须来自 doo 查询）")
    start_at: Optional[str] = Field(default=None, description="开始时间 YYYY-MM-DD HH:mm（可选）")
    end_at: Optional[str] = Field(default=None, description="截止时间 YYYY-MM-DD HH:mm（可选）")


class ShowCardInput(BaseModel):
    card: Literal["batch_preview"] = Field(description="卡片类型")
    title: Optional[str] = Field(default=None, description="卡片标题（可选）")
    project_id: Optional[int] = Field(default=None, description="batch_preview：目标项目 ID")
    project_name: Optional[str] = Field(default=None, description="batch_preview：目标项目名称")
    column: Optional[str] = Field(default=None, description="batch_preview：目标列表名称或 ID（可选，留空为第一个列表）")
    items: Optional[List[PreviewTask]] = Field(default=None, description="batch_preview：将创建的任务")
    tool_call_id: Annotated[str, InjectedToolCallId] = ""


_DESCRIPTION = """在回复中展示一张需要用户处理的卡片（用户直接点按钮操作，不经过你）。

- batch_preview：用户要求「批量建任务 / 拆解成任务」但还没说直接创建时，先用它给出预览（project_id 必填，items 为将创建的任务），用户勾选后点「全部创建」自行创建；不要再用 doo 重复创建。用户明确要求直接创建时则直接用 doo 创建，再在正文用任务链接列表列出结果。

展示任务不要用卡片，按输出规范在正文写任务链接列表。卡片展示后正文只需一两句总结，不要重复卡片内容。"""


def _fallback(card: str, title: str, data: Dict[str, Any]) -> str:
    lines = [f"**{title}**"] if title else []
    project = data.get("project_name") or f"#{data.get('project_id')}"
    lines.append(f"将在项目「{project}」创建以下任务：")
    for item in data.get("items") or []:
        end = f"（截止 {item['end_at']}）" if item.get("end_at") else ""
        lines.append(f"- {item['name']}{end}")
    return "\n".join(lines)


def build_card(params: Dict[str, Any], card_id: str) -> Dict[str, Any]:
    """校验并组装卡片 part 的值；不合格抛 ValueError（错误信息返回给模型）。"""
    card = params.get("card")
    title = (params.get("title") or "").strip()[:100]
    if card == "batch_preview":
        project_id = int(params.get("project_id") or 0)
        if project_id <= 0:
            raise ValueError("batch_preview 需要 project_id")
        items = []
        for item in params.get("items") or []:
            name = str(item.get("name") or "").strip()
            if not name:
                continue
            row = {"name": name[:255]}
            if item.get("content"):
                row["content"] = str(item["content"])[:2000]
            owner = [int(u) for u in (item.get("owner") or []) if int(u) > 0]
            if owner:
                row["owner"] = owner[:10]
            for key in ("start_at", "end_at"):
                if item.get(key):
                    row[key] = str(item[key])[:20]
            items.append(row)
        if not items:
            raise ValueError("batch_preview 需要至少一个任务")
        data = {
            "project_id": project_id,
            "project_name": str(params.get("project_name") or "")[:100],
            "column": str(params.get("column") or "")[:100],
            "items": items[:MAX_ITEMS],
        }
    else:
        raise ValueError(f"不支持的卡片类型：{card}")
    return {"id": card_id, "card": card, "title": title, "data": data, "fallback": _fallback(card, title, data)}


class ShowCardTool(BaseTool):
    name: str = "show_card"
    description: str = _DESCRIPTION
    args_schema: Type[BaseModel] = ShowCardInput

    model_config = ConfigDict(arbitrary_types_allowed=True)

    def _run(self, **kwargs) -> str:
        raise NotImplementedError("Use async version")

    async def _arun(self, tool_call_id: str = "", **kwargs: Any) -> str:
        params = {k: (v.model_dump() if hasattr(v, "model_dump") else v) for k, v in kwargs.items()}
        params = {k: ([i.model_dump() if hasattr(i, "model_dump") else i for i in v] if isinstance(v, list) else v)
                  for k, v in params.items()}
        try:
            value = build_card(params, tool_call_id or "card")
        except (ValueError, TypeError) as e:
            return f"卡片参数错误：{e}"
        try:
            from langgraph.config import get_stream_writer
            get_stream_writer()({"dootask_card": value})
        except Exception:  # noqa: BLE001 —— 图外调用（测试）时没有 writer
            logger.debug("show_card 无 stream writer")
        return "卡片已展示给用户。正文不要再重复卡片内容，只用一两句话总结即可。"
