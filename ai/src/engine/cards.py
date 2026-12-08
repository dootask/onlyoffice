"""结果卡片（A2UI 思路）：Agent 用 show_card 声明一张卡片，前端只用登记过的组件渲染。

卡片目录：
- batch_preview 批量预览：将要创建的多个任务，用户可逐条勾选、改名后「全部创建」，由客户端调用建任务接口
- file_diff_preview 文件差异预览：写前审阅 diff，用户点「应用修改」调用 file/ai/patch 落盘或写入编辑器草稿
- file_updated 文件已更新：写后回报，用户可点「打开文件」或「撤销修改」一键回滚至 prev_version_id
- routine_proposal 定时事项提议（propose_routine，只有 AI 助手有）：用户点「创建」后由客户端调主程序建自定义主动消息

任务列表不再走卡片：模型在正文里按约定格式写任务链接列表，客户端边生成边渲染（见 prompts.py 输出规范）；
历史数据里的 task_list 卡片仍由客户端渲染。

确认卡由 doo 的强制确认流程产生（dootask.confirm_request），不经此工具。
卡片 part：{type: card, id, card, title, data, fallback}；fallback 是 Markdown 降级（旧客户端、通知、搜索）。
"""

import logging
import re
from typing import Annotated, Any, Dict, FrozenSet, List, Literal, Optional, Type

from langchain_core.tools import BaseTool, InjectedToolCallId
from pydantic import BaseModel, ConfigDict, Field

logger = logging.getLogger("ai")

MAX_ITEMS = 50
MAX_FILE_OPS = 50
MAX_DIFF_CHARS = 12000
MAX_DRAFT_CHARS = 200000

ALL_SHOW_CARDS: FrozenSet[str] = frozenset({"batch_preview", "file_diff_preview", "file_updated"})


class PreviewTask(BaseModel):
    name: str = Field(description="任务名称")
    content: Optional[str] = Field(default=None, description="任务描述（可选）")
    owner: Optional[List[int]] = Field(default=None, description="负责人用户 ID 列表（可选，须来自 doo 查询）")
    start_at: Optional[str] = Field(default=None, description="开始时间 YYYY-MM-DD HH:mm（可选）")
    end_at: Optional[str] = Field(default=None, description="截止时间 YYYY-MM-DD HH:mm（可选）")
    custom_fields: Optional[Dict[str, Any]] = Field(
        default=None,
        description="自定义字段映射（可选，键为字段名或字段 ID，单选/多选值支持选项名称或 ID；建议先用 doo field list --project <id> 核对必填字段与可选项）",
    )


class FileDiffPayload(BaseModel):
    added_lines: Optional[int] = Field(default=None, description="新增行数")
    removed_lines: Optional[int] = Field(default=None, description="删除行数")
    unified: Optional[str] = Field(default=None, description="unified diff 文本（来自 doo file patch/write --dry-run）")
    truncated: Optional[bool] = Field(default=None, description="diff 是否已截断")


class ShowCardInput(BaseModel):
    card: Literal["batch_preview", "file_diff_preview", "file_updated"] = Field(description="卡片类型")
    title: Optional[str] = Field(default=None, description="卡片标题（可选）")
    # batch_preview
    project_id: Optional[int] = Field(default=None, description="batch_preview：目标项目 ID")
    project_name: Optional[str] = Field(default=None, description="batch_preview：目标项目名称")
    column: Optional[str] = Field(default=None, description="batch_preview：目标列表名称或 ID（可选，留空为第一个列表）")
    items: Optional[List[PreviewTask]] = Field(default=None, description="batch_preview：将创建的任务")
    # file_diff_preview / file_updated
    file_id: Optional[int] = Field(default=None, description="file_diff_preview / file_updated：文件 ID")
    name: Optional[str] = Field(default=None, description="file_diff_preview / file_updated：文件名称")
    summary: Optional[str] = Field(default=None, description="file_diff_preview / file_updated：修改摘要")
    base_version_id: Optional[int] = Field(default=None, description="file_diff_preview：基准版本号（来自 outline/read，空白文件为 0）")
    operations: Optional[List[Dict[str, Any]]] = Field(default=None, description="file_diff_preview（target=save）：待应用的 patch 操作数组")
    target: Optional[Literal["save", "draft"]] = Field(default=None, description="file_diff_preview：应用目标，save（默认，调 patch 落盘）或 draft（写入当前编辑器草稿）")
    draft_content: Optional[str] = Field(default=None, description="file_diff_preview（target=draft）：待写入编辑器的草稿内容")
    draft_mode: Optional[Literal["replace", "append", "replace_selection"]] = Field(default=None, description="file_diff_preview（target=draft）：草稿写入模式")
    diff: Optional[FileDiffPayload] = Field(default=None, description="file_diff_preview：差异信息（来自 --dry-run 返回的 diff）")
    version_id: Optional[int] = Field(default=None, description="file_updated：写入后的新版本号")
    prev_version_id: Optional[int] = Field(default=None, description="file_updated：写入前的版本号（用于一键撤销；新建文件可为 0）")
    added_lines: Optional[int] = Field(default=None, description="file_updated：新增行数（可选）")
    removed_lines: Optional[int] = Field(default=None, description="file_updated：删除行数（可选）")
    tool_call_id: Annotated[str, InjectedToolCallId] = ""


_CARD_DOCS = {
    "batch_preview": (
        "- batch_preview：用户要求「批量建任务 / 拆解成任务」但还没说直接创建时，先用它给出预览"
        "（project_id 必填，items 为将创建的任务；建议先用 doo field list --project <id> 检查必填自定义字段并预填到 items[].custom_fields），"
        "用户勾选后点「全部创建」自行创建；不要再用 doo 重复创建。"
        "用户明确要求直接创建时则直接用 doo 创建，再在正文用任务链接列表列出结果。"
    ),
    "file_diff_preview": (
        "- file_diff_preview：对文件做大范围改动、存在未保存草稿冲突或需要先给用户确认修改内容时使用；"
        "先用 doo file patch --dry-run 拿到 diff，再把 file_id、name、base_version_id、operations、diff、summary 填入卡片"
        "（或 target=draft + draft_content 写入本地草稿），用户点「应用修改」即可执行。"
    ),
    "file_updated": (
        "- file_updated：通过 doo file patch / write / create 成功修改或创建文件后展示，填入 file_id、name、version_id、"
        "prev_version_id、summary（以及可选 added_lines / removed_lines），用户可直接点「打开文件」或「撤销修改」。"
    ),
}


def describe_show_card(allowed_cards: Optional[FrozenSet[str]] = None) -> str:
    keys = [k for k in ("batch_preview", "file_diff_preview", "file_updated")
            if allowed_cards is None or k in allowed_cards]
    body = "\n".join(_CARD_DOCS[k] for k in keys)
    return (
        "在回复中展示一张需要用户处理的卡片（用户直接点按钮操作，不经过你）。\n\n"
        f"{body}\n\n"
        "展示任务不要用卡片，按输出规范在正文写任务链接列表。卡片展示后正文只需一两句总结，不要重复卡片内容。"
    )


_DESCRIPTION = describe_show_card()


def _fallback(card: str, title: str, data: Dict[str, Any]) -> str:
    lines = [f"**{title}**"] if title else []
    if card == "batch_preview":
        project = data.get("project_name") or f"#{data.get('project_id')}"
        lines.append(f"将在项目「{project}」创建以下任务：")
        for item in data.get("items") or []:
            end = f"（截止 {item['end_at']}）" if item.get("end_at") else ""
            cf = item.get("custom_fields")
            cf_str = ""
            if isinstance(cf, dict) and cf:
                pairs = [f"{k}: {', '.join(map(str, v)) if isinstance(v, list) else v}" for k, v in list(cf.items())[:6]]
                cf_str = f" [{' · '.join(pairs)}]"
            lines.append(f"- {item['name']}{end}{cf_str}")
        return "\n".join(lines)
    if card == "file_diff_preview":
        name = data.get("name") or f"文件 #{data.get('file_id')}"
        diff = data.get("diff") or {}
        stats = ""
        if diff.get("added_lines") is not None or diff.get("removed_lines") is not None:
            stats = f"（+{int(diff.get('added_lines') or 0)} / -{int(diff.get('removed_lines') or 0)}）"
        summary = f"：{data['summary']}" if data.get("summary") else ""
        lines.append(f"待应用的文件修改 — {name}{stats}{summary}")
        return "\n".join(lines)
    if card == "file_updated":
        name = data.get("name") or f"文件 #{data.get('file_id')}"
        summary = f"：{data['summary']}" if data.get("summary") else ""
        lines.append(f"已更新文件「{name}」（版本 #{data.get('version_id')}）{summary}")
        return "\n".join(lines)
    return "\n".join(lines)


def build_card(params: Dict[str, Any], card_id: str, *, allowed_cards: Optional[FrozenSet[str]] = None) -> Dict[str, Any]:
    """校验并组装卡片 part 的值；不合格抛 ValueError（错误信息返回给模型）。"""
    card = params.get("card")
    if allowed_cards is not None and card not in allowed_cards:
        raise ValueError(f"当前技能不支持卡片类型：{card}")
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
            raw_cf = item.get("custom_fields")
            if isinstance(raw_cf, dict) and raw_cf:
                cleaned_cf: Dict[str, Any] = {}
                for k, v in list(raw_cf.items())[:50]:
                    key_str = str(k).strip()[:64]
                    if not key_str or v is None or v == "" or v == []:
                        continue
                    cleaned_cf[key_str] = v
                if cleaned_cf:
                    row["custom_fields"] = cleaned_cf
            items.append(row)
        if not items:
            raise ValueError("batch_preview 需要至少一个任务")
        data = {
            "project_id": project_id,
            "project_name": str(params.get("project_name") or "")[:100],
            "column": str(params.get("column") or "")[:100],
            "items": items[:MAX_ITEMS],
        }
    elif card == "file_diff_preview":
        file_id = int(params.get("file_id") or 0)
        if file_id <= 0:
            raise ValueError("file_diff_preview 需要正整数 file_id")
        target = str(params.get("target") or "save").strip()
        if target not in ("save", "draft"):
            raise ValueError("file_diff_preview 的 target 只能是 save 或 draft")
        data = {
            "file_id": file_id,
            "name": str(params.get("name") or "").strip()[:200],
            "summary": str(params.get("summary") or "").strip()[:200],
            "target": target,
        }
        if target == "save":
            raw_ops = params.get("operations")
            if not isinstance(raw_ops, list) or not raw_ops or not all(isinstance(op, dict) for op in raw_ops):
                raise ValueError("file_diff_preview（target=save）需要非空的 operations 对象数组")
            base_ver = params.get("base_version_id")
            if base_ver is None or int(base_ver) < 0:
                raise ValueError("file_diff_preview（target=save）需要非负整数 base_version_id")
            data["base_version_id"] = int(base_ver)
            data["operations"] = raw_ops[:MAX_FILE_OPS]
        else:
            draft_content = params.get("draft_content")
            if not isinstance(draft_content, str):
                raise ValueError("file_diff_preview（target=draft）需要字符串 draft_content")
            draft_mode = str(params.get("draft_mode") or "replace").strip()
            if draft_mode not in ("replace", "append", "replace_selection"):
                raise ValueError("draft_mode 只能是 replace、append 或 replace_selection")
            data["draft_content"] = draft_content[:MAX_DRAFT_CHARS]
            data["draft_mode"] = draft_mode
        raw_diff = params.get("diff")
        if isinstance(raw_diff, dict):
            diff_out: Dict[str, Any] = {}
            if raw_diff.get("added_lines") is not None:
                diff_out["added_lines"] = max(0, int(raw_diff["added_lines"]))
            if raw_diff.get("removed_lines") is not None:
                diff_out["removed_lines"] = max(0, int(raw_diff["removed_lines"]))
            if raw_diff.get("unified") is not None:
                unified = str(raw_diff["unified"])
                diff_out["unified"] = unified[:MAX_DIFF_CHARS]
                diff_out["truncated"] = bool(raw_diff.get("truncated")) or len(unified) > MAX_DIFF_CHARS
            elif raw_diff.get("truncated") is not None:
                diff_out["truncated"] = bool(raw_diff["truncated"])
            if diff_out:
                data["diff"] = diff_out
    elif card == "file_updated":
        file_id = int(params.get("file_id") or 0)
        if file_id <= 0:
            raise ValueError("file_updated 需要正整数 file_id")
        version_id = int(params.get("version_id") or 0)
        if version_id < 0:
            raise ValueError("file_updated 的 version_id 不能为负数")
        prev_version_id = int(params.get("prev_version_id") or 0)
        if prev_version_id < 0:
            prev_version_id = 0
        data = {
            "file_id": file_id,
            "name": str(params.get("name") or "").strip()[:200],
            "version_id": version_id,
            "prev_version_id": prev_version_id,
            "summary": str(params.get("summary") or "").strip()[:200],
        }
        if params.get("added_lines") is not None:
            data["added_lines"] = max(0, int(params["added_lines"]))
        if params.get("removed_lines") is not None:
            data["removed_lines"] = max(0, int(params["removed_lines"]))
    else:
        raise ValueError(f"不支持的卡片类型：{card}")
    return {"id": card_id, "card": card, "title": title, "data": data, "fallback": _fallback(card, title, data)}


class ShowCardTool(BaseTool):
    name: str = "show_card"
    description: str = _DESCRIPTION
    args_schema: Type[BaseModel] = ShowCardInput
    allowed_cards: Optional[FrozenSet[str]] = Field(default=None, exclude=True)

    model_config = ConfigDict(arbitrary_types_allowed=True)

    def _run(self, **kwargs) -> str:
        raise NotImplementedError("Use async version")

    async def _arun(self, tool_call_id: str = "", **kwargs: Any) -> str:
        params = {k: (v.model_dump() if hasattr(v, "model_dump") else v) for k, v in kwargs.items()}
        params = {k: ([i.model_dump() if hasattr(i, "model_dump") else i for i in v] if isinstance(v, list) else v)
                  for k, v in params.items()}
        try:
            value = build_card(params, tool_call_id or "card", allowed_cards=self.allowed_cards)
        except (ValueError, TypeError) as e:
            return f"卡片参数错误：{e}"
        try:
            from langgraph.config import get_stream_writer
            get_stream_writer()({"dootask_card": value})
        except Exception:  # noqa: BLE001 —— 图外调用（测试）时没有 writer
            logger.debug("show_card 无 stream writer")
        return "卡片已展示给用户。正文不要再重复卡片内容，只用一两句话总结即可。"


# ---------------------------------------------------------------------------
# 定时事项提议
# ---------------------------------------------------------------------------

ASSISTANT_PRESET = "assistant"
ROUTINE_PROMPT_MAX = 500
ROUTINE_TITLE_MAX = 20
_TIME = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
_REPEAT_TEXT = {"daily": "每天", "workday": "工作日"}
_WEEKDAYS = "一二三四五六日"


class ProposeRoutineInput(BaseModel):
    title: str = Field(description="名称，20 字以内，如「每周一项目风险巡检」")
    prompt: str = Field(description="到点后要做的事，写成给 AI 的完整要求（查什么、怎么整理、什么情况下才提醒），500 字以内")
    repeat: Literal["daily", "workday", "weekly"] = Field(description="daily 每天；workday 工作日；weekly 每周的某几天")
    days: Optional[List[int]] = Field(default=None, description="repeat=weekly 时的星期，1（周一）–7（周日）")
    time: str = Field(description="几点，HH:mm，24 小时制")
    tool_call_id: Annotated[str, InjectedToolCallId] = ""


_ROUTINE_DESCRIPTION = """提议一个定时事项：到点后由你只读地查询、整理，再主动私聊发给用户。

用户说「每天 / 每周…提醒我 / 帮我看看 / 定时整理…」这类想让你定期做的事时使用；用户点卡片上的「创建」才会真正建立，不要说已经建好。
到点运行时只能查询，不能改数据、发消息，要做的事要写成查询和整理。时间没说清时按最合理的猜，用户建好后可以在「主动消息」设置里改。"""


def build_routine(params: Dict[str, Any], card_id: str) -> Dict[str, Any]:
    """校验并组装 routine_proposal 卡片；不合格抛 ValueError。"""
    prompt = str(params.get("prompt") or "").strip()
    if not prompt:
        raise ValueError("prompt 不能为空")
    if len(prompt) > ROUTINE_PROMPT_MAX:
        raise ValueError(f"prompt 不能超过 {ROUTINE_PROMPT_MAX} 字")
    title = str(params.get("title") or "").strip()[:ROUTINE_TITLE_MAX] or prompt[:ROUTINE_TITLE_MAX]
    repeat = params.get("repeat")
    if repeat not in ("daily", "workday", "weekly"):
        raise ValueError("repeat 只能是 daily、workday、weekly")
    days: List[int] = []
    if repeat == "weekly":
        days = sorted({int(d) for d in params.get("days") or [] if 1 <= int(d) <= 7})
        if not days:
            raise ValueError("repeat=weekly 时 days 至少一天（1–7）")
    time = str(params.get("time") or "").strip()
    if not _TIME.match(time):
        raise ValueError("time 格式为 HH:mm")
    schedule = {"repeat": repeat, "days": days, "time": time}
    when = _REPEAT_TEXT.get(repeat) or "每周" + "、".join(_WEEKDAYS[d - 1] for d in days)
    fallback = f"**定时事项：{title}**\n{when} {time}\n\n{prompt}"
    return {"id": card_id, "card": "routine_proposal", "title": "",
            "data": {"title": title, "prompt": prompt, "schedule": schedule}, "fallback": fallback}


class ProposeRoutineTool(BaseTool):
    name: str = "propose_routine"
    description: str = _ROUTINE_DESCRIPTION
    args_schema: Type[BaseModel] = ProposeRoutineInput

    model_config = ConfigDict(arbitrary_types_allowed=True)

    def _run(self, **kwargs) -> str:
        raise NotImplementedError("Use async version")

    async def _arun(self, tool_call_id: str = "", **kwargs: Any) -> str:
        try:
            value = build_routine(kwargs, tool_call_id or "routine")
        except (ValueError, TypeError) as e:
            return f"卡片参数错误：{e}"
        try:
            from langgraph.config import get_stream_writer
            get_stream_writer()({"dootask_card": value})
        except Exception:  # noqa: BLE001 —— 图外调用（测试）时没有 writer
            logger.debug("propose_routine 无 stream writer")
        return "提议卡片已展示给用户，用户点「创建」才会建立。正文只用一句话说明，不要重复卡片内容。"
