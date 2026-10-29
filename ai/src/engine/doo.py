"""doo 执行工具（v2）：机器调用规范 + 强制确认。

- 模型给 argv，子进程直接执行（绝不经 shell），以当前用户身份（DOO_TOKEN）+ 页面会话（DOO_SESSION）
- 一律剥掉模型自带的 --yes/-y/--json，再追加 --json：危险操作是否放行只由确认流程决定
- doo 返回 needs_confirm 时调用 interrupt() 挂起 Run，等用户在客户端确认；
  resume 后本工具会整体重跑：第一次调用 doo（不带 --yes）仍返回 needs_confirm 且无副作用，
  随后 interrupt() 直接拿到决定——批准则带 --yes 重发，拒绝则告诉模型用户已拒绝
- 写/危险操作通过 stream writer 上报 action（runner 汇总成审计记录）
"""

import asyncio
import json
import logging
from typing import Annotated, Any, Dict, List, Optional, Tuple, Type

from langchain_core.tools import BaseTool, InjectedToolCallId
from pydantic import BaseModel, ConfigDict, Field

logger = logging.getLogger("ai")

DOO_BIN = "/usr/local/bin/doo"
EXEC_TIMEOUT = 35  # 秒，略大于 doo 内部 30s HTTP / page 轮询超时
STDOUT_LIMIT = 64 * 1024
STDERR_LIMIT = 4 * 1024

ALLOWED_TOP = {
    "task", "project", "column", "dialog", "message", "group",
    "user", "bot", "file", "report", "search", "page", "app", "system",
    "--help", "-h", "--version",
}
_STRIP_FLAGS = {"--yes", "-y", "--json", "--yes=true", "--json=true"}


# ---------------------------------------------------------------------------
# doo meta 缓存：命令 → 风险等级 / 人类可读标题（进程级只读缓存，与请求无关）
# ---------------------------------------------------------------------------

_meta: Optional[Dict[str, Dict[str, Any]]] = None
_meta_lock = asyncio.Lock()


async def _exec(argv: List[str], env: Dict[str, str]) -> Tuple[int, str, str]:
    proc = await asyncio.create_subprocess_exec(
        DOO_BIN, *argv, env=env,
        stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        out_b, err_b = await asyncio.wait_for(proc.communicate(), timeout=EXEC_TIMEOUT)
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        raise
    return proc.returncode, (out_b or b"").decode("utf-8", "replace"), (err_b or b"").decode("utf-8", "replace")


async def load_meta() -> Dict[str, Dict[str, Any]]:
    global _meta
    if _meta is not None:
        return _meta
    async with _meta_lock:
        if _meta is not None:
            return _meta
        table: Dict[str, Dict[str, Any]] = {}
        try:
            code, out, _ = await _exec(["meta", "--json"], {"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": "/tmp"})
            data = (json.loads(out).get("data") or {}) if code == 0 else {}
            for item in data.get("commands") or []:
                table[item["command"]] = {"risk": item.get("risk", "write"), "title": item.get("short", "")}
        except Exception as e:  # noqa: BLE001 —— meta 不可用时退化为按命令名显示
            logger.warning("doo meta 加载失败：%s", e)
        _meta = table
        return table


def _positionals(args: List[str]) -> List[str]:
    out = []
    for a in args:
        if a.startswith("-"):
            break
        out.append(a)
    return out


def describe(args: List[str], meta: Optional[Dict[str, Dict[str, Any]]] = None) -> Tuple[str, str, str]:
    """argv → (命令路径, 标题, 风险)。按最长命令前缀匹配 meta。"""
    meta = meta if meta is not None else (_meta or {})
    words = _positionals(args)
    for n in range(min(len(words), 3), 0, -1):
        path = " ".join(words[:n])
        if path in meta:
            info = meta[path]
            return path, info.get("title") or path, info.get("risk") or "write"
    path = " ".join(words[:2]) or (args[0] if args else "")
    return path, path, "write"


# ---------------------------------------------------------------------------
# 工具
# ---------------------------------------------------------------------------

_DESCRIPTION = """通过 DooTask 命令行 `doo` 执行操作（以当前用户身份，权限由后端校验）。
参数 args 是 doo 的 argv 数组，例如 ["task","list","--project","12"]。返回 JSON 信封：
成功 {"ok":true,"data":...}；失败 {"ok":false,"code":"...","message":"..."}。

全局参数：--fields a,b 只取字段；--limit N 限制条数；--jq 表达式 裁剪输出；--dry-run 预演写操作。
列表/详情数据量大时优先用 --fields / --limit 只取需要的部分。
不确定命令或参数时先执行 ["<子命令>","--help"]。

{index}

危险操作（删除、解散、撤回等）直接调用即可，系统会自动弹出确认交给用户决定，不要自己追加 --yes，也不要先口头询问。
用户拒绝后不要换方式重试同一操作。"""

# 命令速查：约 300 字的索引，细节靠 --help
DOO_INDEX = """命令速查：
- task 任务 list|view|create|subtask|update|move|done|undone|files|dialog|notify|archive|delete
- project 项目 list|view|create|update|exit|delete；column 看板列 list|create|update|delete
- dialog 对话 list|search|view|users|inbox|mytodo|unread|read
- message 消息 send|send-user|list|search|view|withdraw|forward|todo|todolist|todo-remind|done
- group 群组 create|edit|add-user|remove-user|exit|transfer|disband
- user 用户 info|departments|basic|search；bot 机器人 list|view|create|update|delete
- file 文件 list|search|view|fetch|history|create|save|rename|restore|delete
- report 报告 unread|received|my|view|template|submit|analyze|share|mark
- search 全局搜索 <词> [--types task,project,file,...]
- page 页面 context|action|element（操作用户当前浏览器页面；会话失效只影响 page）
- app 应用 list|catalog|fields|install|update|uninstall|logs|call（call 调用已装应用的业务能力：先 app call <ID> 列指令，再 <指令> --describe 看参数）
- system version|settings"""


class DooToolInput(BaseModel):
    args: List[str] = Field(description='doo 的 argv 数组，如 ["task","list","--project","12"]。不要传成单个字符串。')
    tool_call_id: Annotated[str, InjectedToolCallId]


def _text(s: str) -> List[Dict[str, str]]:
    return [{"type": "text", "text": s}]


def _report(action: Dict[str, Any]) -> None:
    try:
        from langgraph.config import get_stream_writer
        get_stream_writer()({"dootask_action": action})
    except Exception:  # noqa: BLE001 —— 图外调用（测试）时没有 writer
        pass


class DooTool(BaseTool):
    name: str = "doo"
    description: str = _DESCRIPTION.replace("{index}", DOO_INDEX)
    args_schema: Type[BaseModel] = DooToolInput
    response_format: str = "content_and_artifact"

    # 请求级注入（每个 Run 新建实例，不串请求）
    token: str = Field(default="", exclude=True)
    session_fd: int = Field(default=0, exclude=True)
    server: str = Field(default="http://nginx", exclude=True)

    model_config = ConfigDict(arbitrary_types_allowed=True)

    def _run(self, args: List[str], tool_call_id: str = "") -> tuple:
        raise NotImplementedError("Use async version")

    def _env(self) -> Dict[str, str]:
        env = {
            "DOO_SERVER": self.server,
            "DOO_TOKEN": (self.token or "").removeprefix("Bearer ").strip(),
            "PATH": "/usr/local/bin:/usr/bin:/bin",
            "HOME": "/tmp",
        }
        if self.session_fd and int(self.session_fd) > 0:
            env["DOO_SESSION"] = str(int(self.session_fd))
        return env

    async def _call(self, argv: List[str]) -> Tuple[int, Dict[str, Any], str]:
        """执行一次，返回 (退出码, 信封, 原始输出)。"""
        try:
            code, out, err = await _exec(argv, self._env())
        except FileNotFoundError:
            logger.error("doo 二进制未找到：%s", DOO_BIN)
            return 1, {"ok": False, "code": "error", "message": "doo 命令不可用"}, ""
        except asyncio.TimeoutError:
            return 1, {"ok": False, "code": "timeout", "message": f"命令超时（>{EXEC_TIMEOUT}s）"}, ""
        logger.info("doo exec argv=%s fd=%s exit=%s", argv, int(self.session_fd or 0), code)
        raw = out.strip()
        try:
            env = json.loads(raw)
            if not isinstance(env, dict) or "ok" not in env:
                raise ValueError
        except ValueError:
            # --help 等非信封输出
            text = (out or err or "").strip()
            env = {"ok": code == 0, "code": None if code == 0 else "error", "message": text[:STDERR_LIMIT]}
            if code == 0:
                env = {"ok": True, "data": text}
        if len(raw) > STDOUT_LIMIT:
            raw = raw[:STDOUT_LIMIT] + "\n…[输出已截断，请用 --fields / --limit / --jq 缩小范围]"
        return code, env, raw

    async def _arun(self, args: List[str], tool_call_id: str = "") -> tuple:
        if not isinstance(args, list) or not args or not all(isinstance(a, str) for a in args):
            return _text("参数错误：args 必须是非空字符串数组"), None
        if args[0] not in ALLOWED_TOP:
            return _text(f"不支持的命令：{args[0]}"), None

        argv = [a for a in args if a not in _STRIP_FLAGS] + ["--json"]
        meta = await load_meta()
        path, title, risk = describe(argv, meta)
        artifact: Dict[str, Any] = {"command": path, "title": title, "risk": risk}

        code, env, raw = await self._call(argv)

        if env.get("code") == "needs_confirm":
            confirm = env.get("confirm") or {}
            request = {
                "id": tool_call_id,
                "summary": confirm.get("summary") or title,
                "command": confirm.get("command") or path,
                "risk": confirm.get("risk") or "danger",
                "targets": confirm.get("targets") or [],
            }
            from langgraph.types import interrupt
            decision = interrupt({"dootask_confirm": request})
            approved = isinstance(decision, dict) and decision.get("approved") is True
            artifact["confirm"] = {**request, "status": "approved" if approved else (decision or {}).get("status", "rejected"),
                                   "by": (decision or {}).get("by") if isinstance(decision, dict) else None}
            if not approved:
                reason = "确认已过期" if artifact["confirm"]["status"] == "expired" else "用户拒绝了该操作"
                _report({**artifact, "ok": False, "code": "rejected"})
                return _text(f"{reason}：{request['summary']}。不要重试，告知用户已取消即可。"), artifact
            code, env, raw = await self._call(argv[:-1] + ["--yes", "--json"])

        artifact["ok"] = bool(env.get("ok"))
        artifact["code"] = env.get("code")
        if not env.get("ok"):
            artifact["message"] = str(env.get("message") or "")[:500]
        if env.get("undo"):
            artifact["undo"] = env["undo"]
        if risk != "read" and "--dry-run" not in argv:
            _report({**artifact, "args": args})

        if env.get("ok"):
            return _text(raw or "（无输出）"), artifact

        ecode = env.get("code")
        if args[0] == "page" and ecode in ("not_found", "permission_denied", "invalid_args") and "会话" in (env.get("message") or ""):
            return _text("页面操作会话已失效（用户可能刷新过页面）。请改用数据命令完成，或提示用户重新打开 AI 助手。"), artifact
        if ecode == "auth_required":
            return _text("登录状态已失效，无法继续操作，请提示用户重新登录后再试。"), artifact
        return _text(raw or json.dumps(env, ensure_ascii=False)), artifact
