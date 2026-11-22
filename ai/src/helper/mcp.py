import json
import logging
import re
from functools import wraps
from typing import Any, Callable, Collection, Dict, List, Optional

from langchain_core.tools import BaseTool, ToolException
from langchain_mcp_adapters.client import MultiServerMCPClient

from helper.config import MCP_CONFIG_PATH

logger = logging.getLogger("ai")


def _wrap_tool_with_error_handling(tool: BaseTool) -> BaseTool:
    """Wrap a tool to handle errors gracefully and return error messages instead of raising.

    Note: MCP tools use response_format="content_and_artifact", so error returns must be
    a tuple of (content, artifact) where content is a list of content blocks.
    """
    original_run = tool._run
    original_arun = tool._arun

    def _format_error_response(error_msg: str) -> tuple:
        """Format error message as content_and_artifact tuple."""
        return ([{"type": "text", "text": error_msg}], None)

    @wraps(original_run)
    def wrapped_run(*args: Any, **kwargs: Any) -> Any:
        try:
            return original_run(*args, **kwargs)
        except ToolException as e:
            error_msg = str(e)
            logger.warning("Tool '%s' execution failed: %s", tool.name, error_msg)
            return _format_error_response(f"Tool execution failed: {error_msg}")
        except Exception as e:
            error_msg = str(e)
            logger.warning("Tool '%s' execution error: %s", tool.name, error_msg)
            return _format_error_response(f"Tool execution error: {error_msg}")

    @wraps(original_arun)
    async def wrapped_arun(*args: Any, **kwargs: Any) -> Any:
        try:
            return await original_arun(*args, **kwargs)
        except ToolException as e:
            error_msg = str(e)
            logger.warning("Tool '%s' execution failed: %s", tool.name, error_msg)
            return _format_error_response(f"Tool execution failed: {error_msg}")
        except Exception as e:
            error_msg = str(e)
            logger.warning("Tool '%s' execution error: %s", tool.name, error_msg)
            return _format_error_response(f"Tool execution error: {error_msg}")

    tool._run = wrapped_run
    tool._arun = wrapped_arun
    return tool


class MCPConfigError(Exception):
    """Raised when MCP 配置文件读写失败。"""


def _default_mcp_config() -> Dict[str, object]:
    return {"mcps": []}


def _normalize_mcp_config(data: Dict[str, object]) -> Dict[str, object]:
    mcps = data.get("mcps")
    if not isinstance(mcps, list):
        data["mcps"] = []
        return data

    normalized_mcps: List[Dict[str, object]] = []

    for item in mcps:
        if not isinstance(item, dict):
            continue

        normalized = dict(item)
        if not isinstance(normalized.get("supportedModels"), list):
            normalized["supportedModels"] = []

        normalized_mcps.append(normalized)

    data["mcps"] = normalized_mcps
    return data


def load_mcp_config_data(fallback_empty: bool = False) -> Dict[str, object]:
    """读取 MCP 配置文件。"""
    if not MCP_CONFIG_PATH.exists():
        return _default_mcp_config()

    try:
        with open(MCP_CONFIG_PATH, "r", encoding="utf-8") as config_file:
            data = json.load(config_file)
            if not isinstance(data, dict):
                data = _default_mcp_config()
            return _normalize_mcp_config(data)
    except Exception as exc:
        if fallback_empty:
            logger.error("❌ 读取 MCP 配置失败: %s", exc)
            return _default_mcp_config()
        raise MCPConfigError("Failed to read MCP config") from exc


def save_mcp_config_data(data: Dict[str, object]) -> None:
    """写入 MCP 配置文件。"""
    normalized = _normalize_mcp_config(data)
    try:
        with open(MCP_CONFIG_PATH, "w", encoding="utf-8") as config_file:
            json.dump(normalized, config_file, ensure_ascii=False, indent=2)
    except Exception as exc:
        raise MCPConfigError("Failed to write MCP config") from exc


def _strip_thinking_suffix(name: str) -> str:
    """去掉历史遗留的 ` (thinking)` 等思考后缀，便于与干净的 model_name 匹配。"""
    return re.sub(r"\s*\(\s*(think|thinking|reasoning)\s*\)\s*$", "", name, flags=re.IGNORECASE).strip()


def _mcp_supports_model(mcp_entry: Dict[str, object], model_name: str) -> bool:
    """检查目标模型是否在 MCP 的支持列表中。"""
    if not model_name:
        return True
    supported = mcp_entry.get("supportedModels")
    if not isinstance(supported, list) or not supported:
        return True
    target = _strip_thinking_suffix(model_name)
    for item in supported:
        model_id = None
        if isinstance(item, dict):
            model_id = item.get("id")
        elif isinstance(item, str):
            model_id = item
        if isinstance(model_id, str) and _strip_thinking_suffix(model_id) == target:
            return True
    return False


def _load_custom_mcp_config(mcp_entry: Dict[str, object], server_key: str) -> Optional[Dict[str, object]]:
    config_value = mcp_entry.get("config")
    parsed_config: Optional[Dict[str, object]] = None

    if isinstance(config_value, str):
        config_text = config_value.strip()
        if not config_text:
            logger.warning("Skipping MCP %s because config is empty", server_key)
            return None
        try:
            maybe_config = json.loads(config_text)
        except json.JSONDecodeError as exc:
            logger.warning("Skipping MCP %s due to invalid JSON config: %s", server_key, exc)
            return None
        if isinstance(maybe_config, dict):
            parsed_config = maybe_config
    elif isinstance(config_value, dict):
        parsed_config = config_value

    if not isinstance(parsed_config, dict):
        logger.warning("Skipping MCP %s because config is not a valid object", server_key)
        return None
    return parsed_config


async def load_mcp_tools_for_model(
    model_name: str,
    server_ids: Optional[Collection[str]] = None,
) -> List[object]:
    """加载管理员自接的外部 MCP 工具（DooTask 自身能力由引擎的 doo 工具承担）。server_ids 为 None 时不按服务器过滤。"""
    try:
        config_data = load_mcp_config_data(fallback_empty=True)
    except MCPConfigError:
        logger.error("Failed to read MCP config when building tool list")
        return []

    mcps = config_data.get("mcps") or []
    if not isinstance(mcps, list):
        return []

    server_configs: Dict[str, Dict[str, object]] = {}

    for mcp in mcps:
        if not isinstance(mcp, dict):
            continue
        if mcp.get("enabled") is False:
            continue
        if server_ids is not None and str(mcp.get("id") or "").strip() not in server_ids:
            continue
        if not _mcp_supports_model(mcp, model_name):
            continue

        server_key = str(mcp.get("id") or mcp.get("name") or "").strip()
        if not server_key:
            server_key = f"mcp-{len(server_configs) + 1}"

        config = _load_custom_mcp_config(mcp, server_key)
        if not config:
            continue
        server_configs[server_key] = config

    if not server_configs:
        mcp_tools = []
    else:
        client = MultiServerMCPClient(server_configs)
        try:
            mcp_tools = await client.get_tools()
        except Exception as exc:
            logger.error("Failed to load MCP tools: %s", exc)
            mcp_tools = []

    return [_wrap_tool_with_error_handling(tool) for tool in mcp_tools]
