"""
Built-in Tools Module

Defines internal tools that are loaded alongside MCP tools.
"""

import logging
import os
import time
from typing import Any, Dict, List, Optional, Type

from langchain_core.tools import BaseTool
from pydantic import BaseModel, ConfigDict, Field

logger = logging.getLogger("ai")


class SearchHelpDocsInput(BaseModel):
    """Input schema for search_help_docs tool."""

    query: str = Field(description="用户问题原文，自然语言")
    locale: str = Field(default="zh", description="语种过滤，zh 或 en，默认 zh")


class SearchHelpDocsTool(BaseTool):
    """检索 DooTask 帮助知识库（ai-kb），用于回答功能用法/概念/操作类问题。"""

    name: str = "search_help_docs"
    description: str = """检索 DooTask 帮助知识库。

使用场景（用户提问命中以下任一即应调用）：
- 询问 DooTask 功能用法："看板列怎么改名"、"怎么快速创建任务"
- 询问产品概念定义："什么是子任务"、"工作流和视图什么区别"
- 询问菜单/按钮位置："AI 助手入口在哪"、"审批中心怎么进"
- 询问操作步骤："怎么把任务分配给别人"
- 询问错误含义："权限不足是什么意思"

返回 top-5 相关文档片段。**严禁编造检索结果之外的内容**：
若返回为空或与问题不相关，直接说"我在帮助文档里没找到相关内容"，不要拼凑答案。"""

    args_schema: Type[BaseModel] = SearchHelpDocsInput
    response_format: str = "content_and_artifact"

    # 请求级打点上下文（每请求新建工具实例，字段注入不会串请求）
    # 形如 {"server_url", "token", "dialog_id", "context_key", "source"}；None 时不打点
    log_context: Optional[Dict[str, Any]] = Field(default=None, exclude=True)

    model_config = ConfigDict(arbitrary_types_allowed=True)

    def _run(self, query: str, locale: str = "zh") -> tuple:
        raise NotImplementedError("Use async version")

    async def _arun(self, query: str, locale: str = "zh") -> tuple:
        try:
            from helper.kb.retriever import search, format_hits
        except Exception as e:
            logger.error(f"search_help_docs import failed: {e}")
            return ([{"type": "text", "text": "帮助文档检索模块未就绪"}], None)

        start = time.perf_counter()
        try:
            hits = await search(query, locale=locale, top_k=5)
        except Exception as e:
            # 基础设施故障已有 error log，不打点
            logger.error(f"search_help_docs search failed: {e}")
            return ([{"type": "text", "text": f"检索失败: {e}"}], None)
        duration_ms = int((time.perf_counter() - start) * 1000)

        if self.log_context:
            from helper.kb.telemetry import fire_search_log
            fire_search_log(
                self.log_context.get("server_url") or "",
                self.log_context.get("token") or "",
                {
                    "query": query,
                    "locale": locale,
                    "source": self.log_context.get("source", ""),
                    "dialog_id": self.log_context.get("dialog_id", 0),
                    "context_key": self.log_context.get("context_key", ""),
                    "source_ids": [h["id"] for h in hits],
                    "top_score": hits[0]["score"] if hits else 0,
                    "result_count": len(hits),
                    "duration_ms": duration_ms,
                },
            )

        content = format_hits(hits)
        artifact = {"hits": [h["id"] for h in hits], "query": query, "locale": locale}
        return ([{"type": "text", "text": content}], artifact)


def _rag_enabled() -> bool:
    return os.environ.get("RAG_ENABLED", "true").lower() in ("true", "1", "yes")


def load_builtin_tools(redis_manager: Any, log_context: Optional[Dict[str, Any]] = None) -> List[BaseTool]:
    """Load all built-in tools.

    Args:
        redis_manager: Redis manager instance
        log_context: 请求级检索打点上下文（见 SearchHelpDocsTool.log_context）

    Returns:
        List of built-in tools
    """
    tools: List[BaseTool] = []
    if _rag_enabled():
        tools.append(SearchHelpDocsTool(log_context=log_context))
    return tools
