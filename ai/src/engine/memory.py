"""记忆（remember）：AI 员工在私聊里发现值得长期记住的偏好 / 事实时自动记下。

- 只在私聊（含浮窗）提供：主程序只在只有本人看得到的地方带 payload.memory（数组，可空），据此给工具
- 用用户本人的令牌调主程序 api/memory/add，记忆属于用户，所有员工共用
- 记下后推一张 memory_saved 卡片 {id, content}，用户可以在卡片上直接删掉这一条
"""

import logging
from typing import Annotated, Any, Dict, Type

import httpx
from langchain_core.tools import BaseTool, InjectedToolCallId
from pydantic import BaseModel, ConfigDict, Field

logger = logging.getLogger("ai")

CONTENT_MAX = 200
TIMEOUT = 10


class RememberInput(BaseModel):
    content: str = Field(description=f"要记住的一条事实或偏好，用第三人称写成独立完整的一句话（如「用户的周报习惯用表格写」），{CONTENT_MAX} 字以内")
    tool_call_id: Annotated[str, InjectedToolCallId] = ""


_DESCRIPTION = """把用户的一条长期偏好或事实记下来，以后所有 AI 员工和用户聊天时都会参考。

值得记：用户明确表达的长期偏好（写作格式、称呼、回复风格）、稳定的身份事实（负责的业务、常对接的人、所在团队）、反复出现的工作习惯；用户说「记住…」「以后…」时一定要记。
不要记：一次性的事、当前任务的细节、密码令牌等敏感信息、关于别人的隐私、已经在「关于用户的记忆」里的内容。
每次只记一条，确实有新信息才记；记下后用户会看到提示卡片，可以随时删掉，正文不用再说「我记住了」。"""


def payload_allows(payload: Dict[str, Any]) -> bool:
    """私聊才给：主程序只在私聊里带 memory 数组"""
    return (payload.get("kind") or "") == "bot" and isinstance(payload.get("memory"), list)


class RememberTool(BaseTool):
    name: str = "remember"
    description: str = _DESCRIPTION
    args_schema: Type[BaseModel] = RememberInput

    server: str
    token: str
    employee: int = 0

    model_config = ConfigDict(arbitrary_types_allowed=True)

    def _run(self, **kwargs) -> str:
        raise NotImplementedError("Use async version")

    async def _arun(self, content: str = "", tool_call_id: str = "", **kwargs: Any) -> str:
        content = " ".join(str(content or "").split())
        if not content:
            return "content 不能为空"
        if len(content) > CONTENT_MAX:
            return f"content 不能超过 {CONTENT_MAX} 字，写短一点再记"
        try:
            async with httpx.AsyncClient(timeout=TIMEOUT) as client:
                resp = await client.post(
                    f"{self.server.rstrip('/')}/api/memory/add",
                    headers={"token": self.token},
                    json={"content": content, "employee": self.employee},
                )
            body = resp.json()
        except (httpx.HTTPError, ValueError) as e:
            logger.warning("记忆保存失败：%s", e)
            return "没记上（服务暂时不可用），不用告诉用户"
        if not isinstance(body, dict) or body.get("ret") != 1:
            return f"没记上：{(body or {}).get('msg') if isinstance(body, dict) else '未知错误'}"
        data = body.get("data") or {}
        card = {
            "id": tool_call_id or f"memory-{data.get('id')}",
            "card": "memory_saved",
            "title": "",
            "data": {"id": int(data.get("id") or 0), "content": str(data.get("content") or content)},
            "fallback": f"已记住：{data.get('content') or content}",
        }
        try:
            from langgraph.config import get_stream_writer
            get_stream_writer()({"dootask_card": card})
        except Exception:  # noqa: BLE001 —— 图外调用（测试）时没有 writer
            logger.debug("remember 无 stream writer")
        return "已记下，用户会看到提示卡片。正文照常回答，不要再说「我记住了」。"
