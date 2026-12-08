"""doo 执行工具（v2）：机器调用规范 + 强制确认。

- 模型给 argv，子进程直接执行（绝不经 shell），以当前用户身份（DOO_TOKEN）+ 页面会话（DOO_SESSION）
- 一律剥掉模型自带的 --yes/-y/--json，再追加 --json：危险操作是否放行只由确认流程决定
- 执行前先校验 argv（check_args）：命令路径必须是前两个词，否则按技能裁剪和确认都会被绕开；
  不许改服务器 / 令牌、变着写 --yes，也不许读本容器里的文件（里面有插件密钥）
- 带技能（toolset）时只放行技能里的命令，发消息一类的命令执行前请用户确认
- 权限模式（mode，成员在员工私聊里选）：ro 只放行查询；auto 发消息、危险操作、改其他应用数据前确认；
  full 全部直接执行。app call 按应用声明的接口方法区分查询（GET/HEAD）和修改，查不到方法按修改算
- doo 返回 needs_confirm 时调用 interrupt() 挂起 Run，等用户在客户端确认；
  resume 后本工具会整体重跑：第一次调用 doo（不带 --yes）仍返回 needs_confirm 且无副作用，
  随后 interrupt() 直接拿到决定——批准则带 --yes 重发，拒绝则告诉模型用户已拒绝
- 写/危险操作通过 stream writer 上报 action（runner 汇总成审计记录）
"""

import asyncio
import json
import logging
import re
import time
from typing import Annotated, Any, Dict, List, Optional, Tuple, Type

from langchain_core.tools import BaseTool, InjectedToolCallId
from pydantic import BaseModel, ConfigDict, Field

from .skills import Toolset
from .task_work import allows_write

logger = logging.getLogger("ai")

DOO_BIN = "/usr/local/bin/doo"
EXEC_TIMEOUT = 35  # 秒，略大于 doo 内部 30s HTTP / page 轮询超时
STDOUT_LIMIT = 64 * 1024
STDERR_LIMIT = 4 * 1024

ALLOWED_TOP = {
    "task", "project", "column", "dialog", "message", "group",
    "user", "bot", "file", "report", "search", "page", "app", "system", "flow", "tag", "field",
    "--help", "-h", "--version",
}
_STRIP_FLAGS = {"--yes", "-y", "--json", "--yes=true", "--json=true"}
_HELP_FLAGS = {"--help", "-h"}
_DENY_FLAGS = {
    "--yes", "--json", "--server", "--token",
    "--file", "--text-file", "--content-file",  # 读的是插件容器里的文件
}
# doo 支持用 @path / @- 从本地文件读取的参数：在插件容器内一律禁止 @ 开头，防止读取容器内密钥/配置
_NO_AT_FILE_FLAGS = {"--content", "--ops"}
_DENY_COMMANDS = {("app", "upload")}  # 同上：位置参数是容器里的文件路径
# 会以用户名义（或在用户可见的地方）发出消息的命令
SEND_COMMANDS = {
    ("message", "send"), ("message", "send-user"), ("message", "forward"),
    ("task", "notify"), ("report", "share"),
}
_BOOL_FLAGS = {"--silence", "--quiet", "-q"}
MODES = ("ro", "auto", "full")
# app call 认得的参数：带值的会吃掉下一个词；不认识的参数分不清指令是哪个，按修改算
_APP_VALUE_FLAGS = {"--arg", "--data", "--fields", "--limit", "--jq"}
_APP_LIST_FLAGS = {"--describe", "--list"}
_APP_BOOL_FLAGS = _APP_LIST_FLAGS | {"--refresh", "--dry-run", "--quiet", "-q"}
_APP_READ_METHODS = {"GET", "HEAD"}
# 发送类命令只认这些参数：不认识的参数不知道吃不吃下一个词，确认卡就可能和实际发出的不一致
_SEND_FLAGS = {"--dialog", "--dialogs", "--user", "--users", "--text", "--message", "--type", "--reply", "--nickname"}
# doo 按 Go 的规则解析整数（010 是 8、0x10 是 16），所以只收十进制且不带前导 0 的写法
_ID = re.compile(r"[1-9][0-9]*")


# ---------------------------------------------------------------------------
# doo meta 缓存：命令 → 风险等级 / 人类可读标题（进程级只读缓存，与请求无关）
# ---------------------------------------------------------------------------

_meta: Optional[Dict[str, Dict[str, Any]]] = None
_meta_lock = asyncio.Lock()
_meta_failed_at = 0.0  # 上次加载失败的时间（monotonic），失败不缓存，过 META_RETRY 秒再试
META_RETRY = 60
META_UNAVAILABLE_NOTE = (
    "命令清单加载失败（doo 命令行不可用或版本过低），暂时无法判断哪些是查询命令，这次运行不能执行命令。"
    "如实告诉用户是系统出了问题、请联系管理员，不要说成权限或环境限制。"
)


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
    """doo meta 的命令表。拿不到时返回空表、记错误日志且不缓存：
    空表下所有命令都按 write 处理，只读运行会一条命令都执行不了，所以偶发失败要能自己恢复。"""
    global _meta, _meta_failed_at
    if _meta is not None:
        return _meta
    async with _meta_lock:
        if _meta is not None:
            return _meta
        if _meta_failed_at and time.monotonic() - _meta_failed_at < META_RETRY:
            return {}
        table: Dict[str, Dict[str, Any]] = {}
        try:
            code, out, err = await _exec(["meta", "--json"], {"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": "/tmp"})
            if code == 0:
                for item in (json.loads(out).get("data") or {}).get("commands") or []:
                    table[item["command"]] = {"risk": item.get("risk", "write"), "title": item.get("short", "")}
            if not table:
                logger.error("doo meta 加载失败：exit=%s 输出=%s", code, (err or out).strip()[:300])
        except Exception as e:  # noqa: BLE001
            logger.error("doo meta 加载失败：%r", e)
        if not table:
            _meta_failed_at = time.monotonic()
            return table
        _meta, _meta_failed_at = table, 0.0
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
# argv 校验
# ---------------------------------------------------------------------------

def check_args(args: List[str], toolset: Optional[Toolset] = None) -> Optional[str]:
    """不合格时返回给模型的原因。args 已剥掉 _STRIP_FLAGS。"""
    if not args:
        return "参数错误：args 必须是非空字符串数组"
    top = args[0]
    if top not in ALLOWED_TOP:
        return f"不支持的命令：{top}"
    if top.startswith("-"):
        return None if len(args) == 1 else f"{top} 只能单独使用"
    for idx, arg in enumerate(args[1:], start=1):
        if arg == "--":
            return "不支持参数：--"
        if arg.startswith("--"):
            name, has_eq, val = arg.partition("=")
            if name in _DENY_FLAGS:
                return f"不支持参数：{name}"
            if name in _NO_AT_FILE_FLAGS:
                if has_eq and val.startswith("@"):
                    return f"不支持 {name} 使用 @文件路径 读取本地文件，请直接传入内容字符串"
                if not has_eq and idx + 1 < len(args) and args[idx + 1].startswith("@"):
                    return f"不支持 {name} 使用 @文件路径 读取本地文件，请直接传入内容字符串"
        elif arg.startswith("-") and "y" in arg.split("=", 1)[0]:
            return f"不支持参数：{arg}"  # -qy、-y=1 等短参数写法的 --yes

    sub = ""
    if top != "search" and len(args) > 1:
        if args[1].startswith("-"):
            if len(args) != 2 or args[1] not in _HELP_FLAGS:
                return f"子命令必须紧跟在 {top} 后面，参数放在子命令之后"
        else:
            sub = args[1]
    if (top, sub) in _DENY_COMMANDS:
        return f"不支持的命令：{top} {sub}"
    if toolset is None:
        return None
    if not toolset.allows(top, sub):
        return f"你没有启用这项技能，不能使用：{' '.join(filter(None, (top, sub)))}。告诉用户你不会做这件事，不要换命令绕过。"
    if (top, sub) == ("app", "call") and any(a.split("=", 1)[0] == "--raw" for a in args):
        return "不支持参数：--raw。只能调用应用声明过的指令"
    if (top, sub) in SEND_COMMANDS and not is_help(args):
        return check_send(args)
    return None


def is_help(args: List[str]) -> bool:
    """只有「命令路径 + 一个 --help」才算查看帮助：-h --help=false 会照常执行。"""
    return len(args) in (2, 3) and args[-1] in _HELP_FLAGS and not any(a.startswith("-") for a in args[:-1])


def app_call_target(args: List[str]) -> Optional[Tuple[str, str]]:
    """app call 的 (应用ID, 指令)：只是列指令、看参数时指令为空；有不认识的参数时返回 None。"""
    words: List[str] = []
    listing = False
    items = iter(args[2:])
    for arg in items:
        if not arg.startswith("-"):
            words.append(arg)
            continue
        name, _, value = arg.partition("=")
        if name in _APP_VALUE_FLAGS:
            if "=" not in arg:
                next(items, None)
        elif name in _APP_BOOL_FLAGS:
            if name in _APP_LIST_FLAGS and value.lower() in ("", "true", "t", "1"):
                listing = True
        else:
            return None
    if not words:
        return None
    return words[0], "" if listing or len(words) < 2 else words[1]


def check_send(args: List[str]) -> Optional[str]:
    """发送类命令要能原样展示在确认卡上，展示不准的写法一律拒绝。"""
    items = iter(args[2:])
    for arg in items:
        if not arg.startswith("-"):
            continue
        name = arg.split("=", 1)[0]
        if name not in _SEND_FLAGS | _BOOL_FLAGS:
            return f"这个命令不支持参数：{name}"
        if name in _SEND_FLAGS and "=" not in arg and next(items, None) is None:
            return f"参数缺少值：{name}"
    words, values = flag_values(args[2:])
    ids = list(words) + [values[name] for name in ("--dialog", "--user", "--reply") if name in values]
    for name in ("--dialogs", "--users"):
        if values.get(name):
            ids.extend(values[name].split(","))
    if not all(_ID.fullmatch(value) for value in ids):
        return "ID 只能是十进制正整数，不带前导 0、空格和多余的词；多个用英文逗号分隔"
    if args[:2] == ["task", "notify"] and len(words) != 1:
        return "需要且只能指定一个任务 ID"
    if not send_targets(args):
        return "缺少接收的会话或成员"
    return None


def scope_search(args: List[str], toolset: Toolset) -> List[str]:
    """全局搜索只搜技能范围内的类型：要的类型与允许的取交集，一个都不剩时搜允许的全部。"""
    rest: List[str] = []
    wanted: List[str] = []
    items = iter(args)
    for arg in items:
        if arg == "--types":
            wanted = next(items, "").split(",")
        elif arg.startswith("--types="):
            wanted = arg.split("=", 1)[1].split(",")
        else:
            rest.append(arg)
    types = {t.strip() for t in wanted} & toolset.search_types or toolset.search_types
    # 紧跟命令放：放末尾会被缺值的参数吞掉，等于搜全部类型
    return rest[:1] + ["--types=" + ",".join(sorted(types))] + rest[1:]


def flag_values(args: List[str]) -> Tuple[List[str], Dict[str, str]]:
    """按 doo（pflag）的规则拆出位置参数和参数值：布尔参数不吃下一个词，同名的以最后一个为准。

    确认卡展示的内容必须和实际发出的一致，所以不能按"找 --text"的方式取值。
    """
    words: List[str] = []
    values: Dict[str, str] = {}
    items = iter(args)
    for arg in items:
        if not arg.startswith("-"):
            words.append(arg)
        elif "=" in arg:
            name, value = arg.split("=", 1)
            values[name] = value
        elif arg in _BOOL_FLAGS:
            values[arg] = "true"
        else:
            values[arg] = next(items, "")
    return words, values


def send_targets(args: List[str]) -> List[Dict[str, Any]]:
    words, values = flag_values(args[2:])
    command = tuple(args[:2])
    if command == ("task", "notify"):
        pairs = [("task", word) for word in words]
    elif command == ("message", "send"):
        pairs = [("dialog", values.get("--dialog", ""))]
    elif command == ("message", "send-user"):
        pairs = [("user", values.get("--user", ""))]
    else:
        pairs = [("dialog", value) for value in values.get("--dialogs", "").split(",")]
        pairs += [("user", value) for value in values.get("--users", "").split(",")]
    return [{"type": kind, "id": int(value)} for kind, value in pairs if _ID.fullmatch(value)]


def send_request(args: List[str], title: str) -> Tuple[str, List[Dict[str, Any]]]:
    """发送类命令的确认内容：(摘要, 目标)。args 已通过 check_send。"""
    words, values = flag_values(args[2:])
    targets = send_targets(args)
    names = {"dialog": "会话", "user": "成员", "task": "任务"}
    where = "、".join(f"{names[t['type']]} #{t['id']}" for t in targets)
    summary = f"{title}（{where}）" if where else title
    if values.get("--nickname"):
        summary += f"（署名：{values['--nickname']}）"
    content = []
    if args[:2] in (["message", "forward"], ["report", "share"]) and words:
        content.append("、".join(f"#{word}" for word in words))
    text = values.get("--message" if args[:2] == ["report", "share"] else "--text", "")
    if text:
        content.append(text)
    if content:
        summary += "：" + " ".join(content)
    return summary, targets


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
_CONFIRM_LINE = "危险操作（删除、解散、撤回等）直接调用即可，系统会自动弹出确认交给用户决定，不要自己追加 --yes，也不要先口头询问。"

# 命令速查：约 300 字的索引，细节靠 --help
DOO_INDEX = """命令速查：
- task 任务 list|view|create|subtask|update|move|done|undone|files|dialog|notify|archive|delete（list/create/update/move 支持 --custom-fields）
- project 项目 list|view|create|update|exit|delete；column 看板列 list|create|update|delete
- flow 工作流 list；tag 任务标签 list|create|update|delete；field 自定义字段 list|usage|create|update|toggle|delete|move-preview
- dialog 对话 list|search|view|users|inbox|mytodo|unread|read
- message 消息 send|send-user|list|search|view|withdraw|forward|todo|todolist|todo-remind|done
- group 群组 create|edit|add-user|remove-user|exit|transfer|disband
- user 用户 info|departments|basic|search；bot 机器人 list|view|create|update|delete
- file 文件 list|search|view|fetch|outline|read|attachment|history|create|patch|write|rollback|save|rename|restore|delete
- report 报告 unread|received|my|view|template|submit|analyze|share|mark
- search 全局搜索 <词> [--types task,project,file,...]
- page 页面 context|action|element|editor-state|apply-draft|office-exec（操作用户当前浏览器页面及活跃 OnlyOffice 编辑器；会话失效只影响 page）
- app 应用 list|catalog|fields|install|update|uninstall|logs|call（call 调用已装应用的业务能力：先 app call <ID> 列指令，再 <指令> --describe 看参数）
- system version|settings"""


READ_ONLY_NOTE = "这次运行只能用查询类命令，创建、修改、删除、发送类命令都会被拒绝。"
RO_MODE_NOTE = "用户选了「只读」：只能用查询类命令（app call 只能调用查询类指令），创建、修改、删除、发送类命令都会被拒绝。"
FULL_MODE_NOTE = "用户选了「完全允许」：删除、发消息等操作不再弹确认，调用后直接执行。"


def describe_tool(toolset: Optional[Toolset] = None, *, read_only: bool = False, subtask_of: int = 0, mode: str = "auto") -> str:
    if toolset is None:
        index = DOO_INDEX
    else:
        lines = ["你能用的命令（其他命令不可用）："]
        for group, names in toolset.commands.items():
            lines.append(f"- {group} " + ("全部子命令（用 --help 查看）" if "*" in names else "|".join(sorted(names))))
        if toolset.search_types:
            lines.append(f"- search <词> 全局搜索（{','.join(sorted(toolset.search_types))}）")
        index = "\n".join(lines)
    if read_only:
        index += "\n\n" + READ_ONLY_NOTE
        if subtask_of:
            index += f"例外：可以用 task subtask {subtask_of} <名称> 给这个任务建子任务。"
    elif mode == "ro":
        index += "\n\n" + RO_MODE_NOTE
    description = _DESCRIPTION.replace("{index}", index)
    if mode == "full" and not read_only:
        description = description.replace(_CONFIRM_LINE, FULL_MODE_NOTE)
    return description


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
    description: str = describe_tool()
    args_schema: Type[BaseModel] = DooToolInput
    response_format: str = "content_and_artifact"

    # 请求级注入（每个 Run 新建实例，不串请求）
    token: str = Field(default="", exclude=True)
    session_fd: int = Field(default=0, exclude=True)
    server: str = Field(default="http://nginx", exclude=True)
    toolset: Optional[Toolset] = Field(default=None, exclude=True)
    read_only: bool = Field(default=False, exclude=True)
    subtask_of: int = Field(default=0, exclude=True)  # 只读运行里允许建子任务的任务（kind=task）
    mode: str = Field(default="auto", exclude=True)  # 权限模式，见模块说明；ro 时 read_only 同时为真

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

    async def _app_call(self, args: List[str]) -> Tuple[str, str]:
        """app call 的 (风险, 确认摘要)：列指令、看参数和 GET/HEAD 指令是查询，其余是修改。"""
        target = app_call_target(args)
        if target and not target[1]:
            return "read", ""
        if not target:
            return "write", f"调用应用指令：{' '.join(args[2:])}"
        appid, command = target
        _, env, _ = await self._call(["app", "call", appid, command, "--describe", "--json"])
        data = env.get("data") if env.get("ok") else None
        method = str(data.get("method") or "").upper() if isinstance(data, dict) else ""
        if method in _APP_READ_METHODS:
            return "read", ""
        where = f"（{method} {data.get('path') or ''}）" if method else ""
        rest = args[args.index(command, 3) + 1:] if command in args[3:] else []
        detail = "：" + " ".join(rest) if rest else ""
        return "write", f"调用应用「{appid}」的指令 {command}{where}{detail}"[:500]

    def _confirm(self, artifact: Dict[str, Any], request: Dict[str, Any]) -> Tuple[bool, str]:
        """挂起等用户决定：(是否批准, 没批准时告诉模型的话)。"""
        from langgraph.types import interrupt
        decision = interrupt({"dootask_confirm": request})
        decision = decision if isinstance(decision, dict) else {}
        if decision.get("approved") is True:
            artifact["confirm"] = {**request, "status": "approved", "by": decision.get("by")}
            return True, ""
        status = decision.get("status", "rejected")
        artifact["confirm"] = {**request, "status": status, "by": decision.get("by")}
        _report({**artifact, "ok": False, "code": "rejected"})
        reason = "确认已过期" if status == "expired" else "用户拒绝了该操作"
        return False, f"{reason}：{request['summary']}。不要重试，告知用户已取消即可。"

    async def _arun(self, args: List[str], tool_call_id: str = "") -> tuple:
        if not isinstance(args, list) or not args or not all(isinstance(a, str) for a in args):
            return _text("参数错误：args 必须是非空字符串数组"), None
        args = [a for a in args if a not in _STRIP_FLAGS]
        error = check_args(args, self.toolset)
        if error:
            return _text(error), None
        if self.toolset is not None and args[0] == "search" and not is_help(args):
            args = scope_search(args, self.toolset)

        argv = args + ["--json"]
        meta = await load_meta()
        path, title, risk = describe(argv, meta)
        app_summary = ""
        if path == "app call" and not is_help(args):
            risk, app_summary = await self._app_call(args)
        artifact: Dict[str, Any] = {"command": path, "title": title, "risk": risk}
        if self.read_only and risk != "read" and not is_help(args) and not allows_write(args, self.subtask_of):
            if not meta:
                return _text(META_UNAVAILABLE_NOTE), None
            return _text(f"不能使用：{path}。{READ_ONLY_NOTE}需要用户动手的事写成建议。"), None

        if self.mode == "full" and not self.read_only:
            argv = args + ["--yes", "--json"]  # 完全允许：不弹确认，危险操作也直接执行
        elif self.toolset is not None and tuple(args[:2]) in SEND_COMMANDS and not is_help(args):
            # 员工发消息先确认；已确认的带 --yes 执行，不会再问第二次
            summary, targets = send_request(args, title)
            approved, reason = self._confirm(artifact, {
                "id": tool_call_id, "summary": summary, "command": path, "risk": "write", "targets": targets,
            })
            if not approved:
                return _text(reason), artifact
            argv = args + ["--yes", "--json"]
        elif app_summary:
            approved, reason = self._confirm(artifact, {
                "id": tool_call_id, "summary": app_summary, "command": path, "risk": "write", "targets": [],
            })
            if not approved:
                return _text(reason), artifact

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
            approved, reason = self._confirm(artifact, request)
            if not approved:
                return _text(reason), artifact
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
