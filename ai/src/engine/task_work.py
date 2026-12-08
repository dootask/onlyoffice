"""交给员工的任务（kind=task）：主程序在任务详情里把任务交给员工，员工用指派人的身份干活。

- doo 只放行查询命令，外加 `task subtask <这个任务>`（员工要有「任务」技能）；不给卡片和外部 MCP
- 结果只能通过 submit_task 交回：done（说明 + Markdown 文档）或 need_help（要问的问题）
- 讨论区消息和附件由主程序以员工署名发出，员工自己不发消息
- 第一轮重置线程；「再改改」和「回复后继续」沿用检查点，员工记得之前做过什么
"""

import json
import logging
from typing import Any, Dict, List, Literal, Type

from langchain_core.tools import BaseTool
from pydantic import BaseModel, ConfigDict, Field

logger = logging.getLogger("ai")

START = "start"
REVISE = "revise"
RESUME = "resume"

DOCUMENT_MAX = 100_000
MESSAGE_MAX = 2_000
TITLE_MAX = 60

SCENE_ZH = """
## 任务场景
有人把一个任务交给了你。你用「当前用户」（指派人）的身份和权限干活，结果会在任务的讨论区里交给任务负责人审阅。
- 先用 doo task view 看清任务的描述、自定义字段、子任务、附件和讨论区（doo message list --dialog <任务的 dialog_id>），再查需要的资料，不要编造。
- 只能查询，外加用 doo task subtask {task_id} <名称> 给这个任务建子任务（确实需要把工作拆开时才建，不要重复建已有的）。不能完成任务，不能改负责人、截止时间、协助人员、自定义字段，不能动别的任务，也不能发消息。
- 做完后必须调用 submit_task 交回结果：status=done，document 是完整的 Markdown 产出文档（标题、结论、依据、下一步），message 是写给负责人的一两句说明。
- 缺少关键信息、没法做下去时，调用 submit_task，status=need_help，message 写清楚要问的问题（一次问完，具体到可以直接回答）。能合理假设的就先假设并在文档里写明，不要动不动就问。
- 调用 submit_task 之后不要再输出别的内容。"""


def scene_prompt(payload: Dict[str, Any]) -> str:
    task = payload.get("task") or {}
    return SCENE_ZH.replace("{task_id}", str(int(task.get("task_id") or 0)))


def input_text(task: Dict[str, Any]) -> str:
    """本轮输入：第一轮是任务本身，之后是审阅意见或讨论区里的回复。"""
    mode = task.get("mode") or START
    head = f"[现在是 {task.get('now') or ''}]"
    text = str(task.get("text") or "").strip()
    if mode == REVISE:
        return f"{head}\n负责人审阅了你交的文档，要你按下面的意见改一版，改完重新调用 submit_task 交一份完整的新文档：\n{text}"
    if mode == RESUME:
        return f"{head}\n你提的问题在讨论区里有了回复，按回复接着做完，然后调用 submit_task：\n{text}"
    target: Dict[str, Any] = {
        "task_id": int(task.get("task_id") or 0),
        "name": str(task.get("name") or ""),
        "project_id": int(task.get("project_id") or 0),
        "project": str(task.get("project") or ""),
    }
    raw_cf = task.get("custom_fields")
    if isinstance(raw_cf, list) and raw_cf:
        cf_items = []
        for item in raw_cf[:30]:
            if not isinstance(item, dict):
                continue
            name = str(item.get("name") or "").strip()
            if not name:
                continue
            entry: Dict[str, Any] = {
                "name": name,
                "type": str(item.get("type") or ""),
                "display": str(item.get("display") or ""),
            }
            if item.get("required"):
                entry["required"] = True
            cf_items.append(entry)
        if cf_items:
            target["custom_fields"] = cf_items
    return f"{head}\n交给你的任务：\n{json.dumps(target, ensure_ascii=False)}\n先查看任务详情，再动手。"


def allows_write(args: List[str], task_id: int) -> bool:
    """只读运行里额外放行的写命令：给这个任务建子任务（父任务 ID 必须紧跟在子命令后面）。"""
    return task_id > 0 and len(args) >= 4 and args[:2] == ["task", "subtask"] and args[2] == str(task_id)


class SubmitTaskInput(BaseModel):
    status: Literal["done", "need_help"] = Field(description="done 做完了；need_help 缺信息，要问负责人")
    message: str = Field(description="done 时写给负责人的一两句说明；need_help 时要问的问题")
    title: str = Field(default="", description="done 时产出文档的标题（会作为附件文件名），60 字以内")
    document: str = Field(default="", description="done 时完整的 Markdown 产出文档")


_DESCRIPTION = """交回这个任务的结果，每轮运行最后调用一次。
done：document 放完整的 Markdown 产出文档，message 写给负责人的一两句说明；
need_help：message 写要问负责人的问题。"""


def build_submit(params: Dict[str, Any]) -> Dict[str, Any]:
    """校验并整理交回的结果；不合格抛 ValueError。"""
    status = params.get("status")
    if status not in ("done", "need_help"):
        raise ValueError("status 只能是 done 或 need_help")
    message = str(params.get("message") or "").strip()
    document = str(params.get("document") or "").strip()
    if status == "done" and not document:
        raise ValueError("done 时 document 不能为空")
    if status == "need_help" and not message:
        raise ValueError("need_help 时 message 要写清楚问题")
    if len(document) > DOCUMENT_MAX:
        raise ValueError(f"document 不能超过 {DOCUMENT_MAX} 字")
    return {
        "status": status,
        "message": message[:MESSAGE_MAX],
        "title": str(params.get("title") or "").strip()[:TITLE_MAX],
        "document": document if status == "done" else "",
    }


class SubmitTaskTool(BaseTool):
    name: str = "submit_task"
    description: str = _DESCRIPTION
    args_schema: Type[BaseModel] = SubmitTaskInput

    model_config = ConfigDict(arbitrary_types_allowed=True)

    def _run(self, **kwargs) -> str:
        raise NotImplementedError("Use async version")

    async def _arun(self, **kwargs: Any) -> str:
        try:
            value = build_submit(kwargs)
        except (ValueError, TypeError) as e:
            return f"参数错误：{e}"
        try:
            from langgraph.config import get_stream_writer
            get_stream_writer()({"dootask_task": value})
        except Exception:  # noqa: BLE001 —— 图外调用（测试）时没有 writer
            logger.debug("submit_task 无 stream writer")
        if value["status"] == "done":
            return "已交回，系统会把文档发到任务讨论区请负责人审阅。不要再输出别的内容。"
        return "问题已交回，系统会在任务讨论区 @负责人。不要再输出别的内容。"
