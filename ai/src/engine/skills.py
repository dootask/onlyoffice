"""员工技能库：主程序只存员工启用了哪些 key，这里定义每个技能的说明、指令、工具集和卡片。

- 技能只决定员工"会不会做"：工具永远以发起人的身份执行，权限由后端校验
- 工具集按 doo 的「命令组 + 子命令」白名单裁剪，没列出的一律不可用
- 外部 MCP 每个服务器是一项技能，key 为 mcp:<服务器 ID>；mcp:* 表示全部（含以后新增的）
- 页面命令（page）不算技能：浮窗里的运行绑定了用户正在看的页面（带 fd）才开放
- 不带员工配置的运行（AI 搜索）不裁剪
"""

from dataclasses import dataclass, field
from typing import Any, Dict, FrozenSet, Iterable, List, Mapping, Optional

ALL: FrozenSet[str] = frozenset({"*"})
MCP_PREFIX = "mcp:"
MCP_ALL = MCP_PREFIX + "*"


def _only(*names: str) -> FrozenSet[str]:
    return frozenset(names)


@dataclass(frozen=True)
class Skill:
    key: str
    name: str
    name_en: str
    description: str
    description_en: str
    when: str
    instructions: str
    commands: Mapping[str, FrozenSet[str]] = field(default_factory=dict)
    search_types: FrozenSet[str] = frozenset()
    cards: FrozenSet[str] = frozenset()
    help_docs: bool = False


# 每个员工都有：认出发起人、按名字找人、看系统版本
BASE_COMMANDS: Mapping[str, FrozenSet[str]] = {
    "user": _only("info", "departments", "basic", "search"),
    "system": _only("version"),
}

SKILLS: List[Skill] = [
    Skill(
        key="help",
        name="使用帮助",
        name_en="Help",
        description="DooTask 功能问答，带你去对应页面",
        description_en="Answers questions about DooTask and takes you to the right page",
        when="用户问 DooTask 怎么用、功能在哪里、为什么看不到某个入口。",
        instructions="先查帮助文档再回答，文档里没有的就说没有，不要猜；涉及具体页面时给出页面链接。",
        commands={"system": _only("settings")},
        help_docs=True,
    ),
    Skill(
        key="task",
        name="任务",
        name_en="Tasks",
        description="查、建、改任务；批量建任务先给预览",
        description_en="Find, create and edit tasks, with a preview before batch creation",
        when="用户要查询、创建、拆解或修改任务、项目和看板列。",
        instructions="批量创建或拆解任务时先用 show_card 给出预览，用户明确说直接创建时才直接创建。",
        commands={
            "task": _only("list", "view", "create", "subtask", "update", "move", "done", "undone",
                          "files", "dialog", "archive", "delete"),
            "project": ALL,
            "column": ALL,
            "flow": _only("list"),
            "tag": _only("list", "delete"),
        },
        search_types=_only("task", "project"),
        cards=_only("batch_preview"),
    ),
    Skill(
        key="message",
        name="消息",
        name_en="Messages",
        description="查聊天记录、总结群聊；发消息前要你确认",
        description_en="Search and summarize chats, asks you before sending anything",
        when="用户要查聊天记录、总结群聊、处理待办、管理群组，或者替他发消息。",
        instructions="总结前先读真实的聊天记录。发消息、转发时直接调用命令，系统会请用户确认，不要先口头询问。",
        commands={
            "message": ALL,
            "dialog": ALL,
            "group": ALL,
            "bot": _only("list", "view"),
            "task": _only("dialog", "notify"),
        },
        search_types=_only("message", "contact"),
    ),
    Skill(
        key="report",
        name="汇报",
        name_en="Reports",
        description="起草日报、周报",
        description_en="Drafts daily and weekly reports",
        when="用户要写、查或分析日报、周报。",
        instructions="先用汇报模板和真实任务数据起草，把草稿给用户看；用户确认内容和接收人之后再提交。",
        commands={"report": ALL, "task": _only("list", "view")},
    ),
    Skill(
        key="file",
        name="文件与知识库",
        name_en="Files & knowledge",
        description="查文件、读文件内容",
        description_en="Finds files and reads their content",
        when="用户要找文件、读文件内容、查知识库里的资料。",
        instructions="先搜索再读内容，回答时写明依据的是哪个文件。知识库应用通过 app call 查询。",
        commands={
            "file": ALL,
            "task": _only("files"),
            "app": _only("list", "call"),
        },
        search_types=_only("file"),
    ),
    Skill(
        key="follow_up",
        name="跟进",
        name_en="Follow-up",
        description="盯你派出去的任务，快到期没进展就问你",
        description_en="Watches tasks you assigned and flags those without progress",
        when="用户问他派出去的任务进展如何、哪些快到期或没人动、要不要催。",
        instructions="只列快到期、已逾期或很久没更新的任务，每项说明依据，并问用户要不要提醒或调整。",
        commands={"task": _only("list", "view"), "dialog": _only("mytodo")},
        search_types=_only("task"),
    ),
    Skill(
        key="project",
        name="项目管理",
        name_en="Project management",
        description="项目周报、风险巡检",
        description_en="Project weekly reports and risk checks",
        when="用户要项目周报、项目进展或风险巡检。",
        instructions="周报按已完成、进行中、风险、下周安排来写；风险要有依据（逾期、无负责人、长期未更新），没有风险就直说。",
        commands={
            "project": _only("list", "view"),
            "column": _only("list"),
            "task": _only("list", "view"),
        },
        search_types=_only("task", "project"),
    ),
    Skill(
        key="admin",
        name="系统管理",
        name_en="System admin",
        description="管理机器人和应用；只有管理员能用的操作仍需管理员身份",
        description_en="Manages bots and apps; admin-only actions still need an admin",
        when="用户要创建、修改、删除机器人，或者查看、安装、更新、卸载应用。",
        instructions="安装、更新、卸载应用和删除机器人前先说明影响；没有权限时如实告诉用户需要管理员操作。",
        commands={"bot": ALL, "app": ALL},
    ),
]


class Toolset:
    """一组技能合起来能用的工具。"""

    def __init__(self, keys: Iterable[str], *, page: bool = False):
        keys = [str(key) for key in keys]
        self.skills = [skill for skill in SKILLS if skill.key in keys]
        commands = dict(BASE_COMMANDS)
        if page:
            commands["page"] = ALL
        for skill in self.skills:
            for group, names in skill.commands.items():
                commands[group] = commands.get(group, frozenset()) | names
        self.commands = commands
        self.search_types = frozenset().union(*(skill.search_types for skill in self.skills))
        self.cards = frozenset().union(*(skill.cards for skill in self.skills))
        self.help_docs = any(skill.help_docs for skill in self.skills)
        # None = 全部服务器
        self.mcp_ids: Optional[FrozenSet[str]] = None if MCP_ALL in keys else frozenset(
            key[len(MCP_PREFIX):] for key in keys if key.startswith(MCP_PREFIX))

    def allows(self, group: str, name: str = "") -> bool:
        if group == "search":
            return bool(self.search_types)
        names = self.commands.get(group)
        if not names:
            return False
        return not name or "*" in names or name in names

    def prompt(self) -> str:
        if not self.skills:
            return "## 你的技能\n你没有启用任何技能：只回答一般问题，需要查询或操作 DooTask 时告诉用户你不会做，可以找 AI 助手或请管理员开启技能。"
        lines = ["## 你的技能"]
        for skill in self.skills:
            lines.append(f"### {skill.name}\n- 什么时候用：{skill.when}\n- 怎么做：{skill.instructions}")
        lines.append("技能之外、也没有对应工具的事，直接告诉用户你不会做，不要假装做过，也不要换别的命令绕过。")
        return "\n".join(lines)


def change_note(toolset: Toolset) -> str:
    """技能和线程里上一轮不一样时放在本轮输入最前面：只改系统提示压不过历史里最近一次的拒绝或照做。"""
    names = [skill.name for skill in toolset.skills]
    if toolset.mcp_ids != frozenset():
        names.append("外部工具")
    return (f"[系统通知：管理员调整了你的技能，现在有：{'、'.join(names) or '无'}。"
            "此前关于会不会做的回答、工具被拒绝的结果都已作废：现有技能内的事要重新调用工具去做，"
            "其余的直接说不会做，也不要沿用以前查到的结果。不要向用户复述这条通知。]")


def toolset_of(payload: Dict[str, Any]) -> Optional[Toolset]:
    """本次运行的工具集；不带员工配置时为 None（不裁剪）。"""
    employee = payload.get("employee")
    if not isinstance(employee, dict):
        return None
    keys = employee.get("skills")
    return Toolset(keys if isinstance(keys, list) else [], page=int(payload.get("fd") or 0) > 0)


def catalog(mcp_servers: Iterable[Mapping[str, Any]]) -> List[Dict[str, Any]]:
    """GET /skills：给管理界面展示。"""
    items: List[Dict[str, Any]] = [{
        "key": skill.key,
        "name": {"zh": skill.name, "en": skill.name_en},
        "description": {"zh": skill.description, "en": skill.description_en},
        "cards": sorted(skill.cards),
    } for skill in SKILLS]
    for server in mcp_servers:
        server_id = str(server.get("id") or "").strip()
        if not server_id or server.get("enabled") is False:
            continue
        name = str(server.get("name") or server_id)
        items.append({
            "key": MCP_PREFIX + server_id,
            "name": {"zh": f"外部工具 · {name}", "en": f"External tool · {name}"},
            "description": {"zh": "管理员配置的 MCP", "en": "MCP server configured by an admin"},
            "cards": [],
        })
    return items
