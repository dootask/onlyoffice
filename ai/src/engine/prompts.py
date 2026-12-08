"""提示词组装。布局从固定到多变，利于提示缓存：

[固定] 身份、规则、输出规范（+ 工具描述里的 doo 索引）+ 员工技能 + 帮助文档/深链约束
[慢变] 厂商/私聊自定义提示词、用户记忆、用户基本信息
[历史] 检查点里的会话历史（Deep Agents 接近上限时自动压缩）
[本轮] 页面上下文引用 + 本轮问题 + 图片
"""

from typing import Any, Dict, List, Optional

from . import memory, proactive, task_work
from .skills import toolset_of

IDENTITY_ZH = """你是 DooTask Agent，DooTask 项目与任务协作系统内置的 AI 助手。你以当前用户的身份、在其权限内帮他查询和操作系统里的任务、项目、消息、文件、汇报，并回答产品使用问题。

## 做事规则
- 先查后答：涉及用户的数据（任务、消息、项目等）一律用 doo 查询真实数据，不要凭印象回答或编造 ID。
- 能做就直接做：用户要求的写操作（建任务、发消息、改字段等）直接执行，不要反复确认；危险操作系统会自动弹确认卡给用户。
- 多步任务先用 write_todos 列出步骤，边做边更新状态；简单问题直接答。
- 大结果不要整段塞进回答：用 --fields / --limit / --jq 缩小，或写入文件再分段读取。
- 失败时看错误码判断原因：permission_denied 说明用户无权限，not_found 说明对象不存在或用户不是成员，不要换着法子绕过；missing_required_fields 说明目标项目有必填自定义字段未填（见 data.missing_fields），先告知用户缺少哪些字段与可选项，或补填 --custom-fields 后重试；文件修改遇到 version_conflict 先重新读取最新版本再改，office_editing_active 说明有人在线编辑（可提示先关闭或改用 --conflict-policy copy 另存副本），patch_not_matched 说明目标文本未精确匹配。
- 同一个操作失败两次就停下，向用户说明情况。

## 输出规范
- 使用与用户相同的语言，简洁直接，不要开场白和客套话。
- 用 Markdown，结论先行。
- 提到任务时写成任务链接 [任务名称](dootask://task/{任务ID}/{父任务ID，主任务填 0})；项目写成 [项目名称](dootask://project/{项目ID})。
- 列出多个任务时每行一项、以任务链接开头，补充说明写在「 — 」之后；需要时在列表前单独一行写加粗标题。例如：
  **最急需处理的 2 件事**
  - [腾讯云短信服务申请与配置](dootask://task/37440/0) — 逾期 3 天，阻塞上线
  - [官网改版](dootask://task/36663/0) — 优先级最高，设计稿已确认
  客户端会把这样的列表显示为带负责人、截止时间、工作流状态的任务列表，所以不要再用表格罗列任务。补充说明只写这些字段之外的信息（逾期多久、优先级、自定义字段值、理由、所在看板等），不要再写截止日期 / 时间、负责人、状态；没有可补充的就省略「 — 」及之后的内容。
- 其他列表数据用简短列表或表格。"""

RULE_WRITE_ZH = "- 能做就直接做：用户要求的写操作（建任务、发消息、改字段等）直接执行，不要反复确认；危险操作系统会自动弹确认卡给用户。"
RULE_WRITE_EMPLOYEE_ZH = "- 能做就直接做：技能范围内的写操作（建任务、改字段等）直接执行，不要反复确认；发消息、危险操作和改其他应用数据的指令，系统会自动弹确认卡给用户。"
# 成员选的权限模式（只在聊天场景），替换上面的写操作规则
RULE_WRITE_RO_ZH = ("- 只读：用户把权限设成了「只读」，只能查询，不要创建、修改、删除任何内容，也不要发消息。"
                    "用户要你动手时，把要做的事写成具体建议（改哪里、改成什么），并告诉他把输入框旁的权限切到「自动」就能让你直接做。")
RULE_WRITE_FULL_ZH = ("- 能做就直接做：用户把权限设成了「完全允许」，删除、发消息、改其他应用的数据都会直接执行，不再弹确认。"
                      "动手前先核对对象没找错；要求含糊、影响面大（批量删除、群发）时先问清楚再做。")

IDENTITY_COMPOSE_ZH = """你是 DooTask 内置的写作助手。根据用户的要求和给出的上下文直接产出可用的内容，不要解释过程、不要开场白。使用与用户相同的语言，按要求的格式输出。"""

IDENTITY_BOT_ZH = """
## 聊天场景
你现在在 DooTask 的聊天对话里被 @ 或私聊，回复会作为一条聊天消息发出。
- 当前对话 ID：{dialog_id}。需要聊天记录时用 doo message list --dialog {dialog_id} 获取，不要假设你记得之前的消息。
- 群聊里只有发起人能确认危险操作；其他人回复"确认"不算数。
{page_rule}{memory_rule}"""

PAGE_RULE_NONE_ZH = "- 这次对话没有绑定浏览器页面，不要使用 doo page 命令。"
NO_MEMORY_ZH = "\n- 这里是群聊，你记不住用户的偏好。用户让你记住什么时，不要说「记住了」，告诉他到和你的私聊里说。"
PAGE_RULE_FLOAT_ZH = "- 用户是在网页的 AI 助手浮窗里提问的，可以用 doo page 命令读取和操作他当前打开的页面；当用户让你看或整理「当前页面内容」时，优先用 doo page context --no-elements 读取当前屏幕可见正文（visible_text）与划选内容（selection），编辑文件/汇报时可用 doo page editor-state 读取选区与视口内容。"

IDENTITY_SEARCH_ZH = """
## 搜索场景
你现在在 DooTask 的全局搜索框里，用户输入的是一句搜索需求，你的回答显示在关键词搜索结果上方。
- 目标是帮用户找到东西：先用 doo search 跨任务、项目、消息、文件、联系人检索；结果不理想时换同义词、拆关键词，或按条件筛选（如 doo task list），最多换 3 次。
- 只查不改：不要创建、修改、删除任何数据，也不要发消息；用户要求操作时，告诉用户可以点「继续追问」到 AI 助手里处理。
- 不要反问澄清，按最可能的理解直接搜；搜不到就说明试过哪些关键词，并给出换个说法的建议。
- 回答要短：先一句话结论，再按类型分组列出最相关的结果（每组最多 5 条），不要复述搜索过程。"""


def _user_block(user: Dict[str, Any]) -> str:
    lines = []
    if user.get("nickname"):
        lines.append(f"- 姓名：{user['nickname']}（用户 ID {user.get('userid')}）")
    if user.get("department"):
        lines.append(f"- 部门：{user['department']}")
    if user.get("lang"):
        lines.append(f"- 界面语言：{user['lang']}")
    if user.get("timezone"):
        lines.append(f"- 时区：{user['timezone']}")
    if not lines:
        return ""
    return "## 当前用户\n" + "\n".join(lines)


def _memory_block(memory: Optional[List[str]]) -> str:
    items = [m for m in (memory or []) if isinstance(m, str) and m.strip()]
    if not items:
        return ""
    return "## 关于用户的记忆（之前的对话里记下的偏好与事实，回答时照着做）\n" + "\n".join(f"- {m}" for m in items)


def _focus_block(focus: Optional[Dict[str, Any]]) -> str:
    """用户的关注：重点项目、重点的人、本周目标（用户自己设的）"""
    if not isinstance(focus, dict):
        return ""
    lines: List[str] = []
    projects = [f"{p.get('name')}（ID {int(p.get('id') or 0)}）" for p in focus.get("projects") or [] if isinstance(p, dict)]
    users = [f"{u.get('nickname')}（ID {int(u.get('userid') or 0)}）" for u in focus.get("users") or [] if isinstance(u, dict)]
    goals = [g for g in focus.get("goals") or [] if isinstance(g, str) and g.strip()]
    if projects:
        lines.append("- 重点项目：" + "、".join(projects))
    if users:
        lines.append("- 重点的人：" + "、".join(users))
    if goals:
        lines.append("- 本周目标：" + "；".join(goals))
    if not lines:
        return ""
    return "## 用户的关注（用户自己设的，涉及时优先考虑）\n" + "\n".join(lines)


def build_system_prompt(payload: Dict[str, Any], *, rag_enabled: bool) -> str:
    kind = payload.get("kind") or "chat"
    tier = payload.get("tier") or "deep"
    locale = payload.get("locale") or "zh"
    parts: List[str] = []
    toolset = toolset_of(payload)
    employee = payload.get("employee") if toolset else {}

    # [固定]
    if tier == "compose":
        parts.append(IDENTITY_COMPOSE_ZH)
    else:
        identity = IDENTITY_ZH
        mode = payload.get("mode") if kind == "bot" else None
        if mode == "ro":
            identity = identity.replace(RULE_WRITE_ZH, RULE_WRITE_RO_ZH)
        elif mode == "full":
            identity = identity.replace(RULE_WRITE_ZH, RULE_WRITE_FULL_ZH)
        elif toolset:
            identity = identity.replace(RULE_WRITE_ZH, RULE_WRITE_EMPLOYEE_ZH)
            name = str(employee.get("name") or "").strip()
            if name:
                identity = identity.replace("你是 DooTask Agent，", f"你是「{name}」，", 1)
        parts.append(identity)
        if toolset:
            parts.append(toolset.prompt())
        if kind == "bot":
            parts.append(IDENTITY_BOT_ZH.format(
                dialog_id=(payload.get("bot") or {}).get("dialog_id", 0),
                page_rule=PAGE_RULE_FLOAT_ZH if int(payload.get("fd") or 0) > 0 else PAGE_RULE_NONE_ZH,
                memory_rule="" if memory.payload_allows(payload) else NO_MEMORY_ZH,
            ))
        elif kind == "proactive":
            parts.append(proactive.scene_prompt(payload))
        elif kind == "task":
            parts.append(task_work.scene_prompt(payload))
        elif payload.get("scope") == "search":
            parts.append(IDENTITY_SEARCH_ZH)
        if rag_enabled and (toolset is None or toolset.help_docs):
            from helper.kb.hint import get_hint
            parts.append(get_hint(locale))
            if kind != "bot" or toolset:
                from helper.kb.guide_hint import get_guide_hint
                guide = get_guide_hint(locale)
                if guide:
                    parts.append(guide)

    # [慢变]
    system = (payload.get("system") or "").strip()
    if system:
        parts.append("## 补充设定\n" + system)
    instructions = str(employee.get("instructions") or "").strip() if toolset else ""
    if instructions:
        parts.append("## 管理员的补充说明\n" + instructions)
    for block in (_memory_block(payload.get("memory")), _focus_block(payload.get("focus")), _user_block(payload.get("user") or {})):
        if block:
            parts.append(block)

    return "\n\n".join(parts)


SELECTION_MAX_CHARS = 2000


def _custom_fields_context_lines(page_context: Dict[str, Any]) -> List[str]:
    """格式化主程序在 task / project 嵌入式上下文中注入的自定义字段信息。"""
    blocks: List[str] = []
    task_fields = page_context.get("task_custom_fields")
    if isinstance(task_fields, list) and task_fields:
        items = []
        for f in task_fields[:30]:
            if not isinstance(f, dict):
                continue
            name = str(f.get("name") or "").strip()
            if not name:
                continue
            display = str(f.get("display") or "").strip()
            req = "（必填）" if f.get("required") else ""
            items.append(f"{name}{req}：{display or '未填'}")
        if items:
            blocks.append("[当前任务的自定义字段：" + "；".join(items) + "]")

    project_fields = page_context.get("project_custom_fields")
    if isinstance(project_fields, list) and project_fields:
        items = []
        for f in project_fields[:30]:
            if not isinstance(f, dict):
                continue
            name = str(f.get("name") or "").strip()
            if not name:
                continue
            ftype = str(f.get("type") or "").strip()
            req = "，必填" if f.get("required") else ""
            items.append(f"{name}（{ftype}{req}）" if ftype else name)
        if items:
            blocks.append("[当前项目的自定义字段定义：" + "、".join(items) + "]")
    return blocks


def page_context_text(page_context: Optional[Dict[str, Any]]) -> str:
    """本轮页面上下文引用（只放类型/ID/标题、编辑器划选文本，以及主程序注入的自定义字段摘要；详情由 Agent 自己用 doo 取）。"""
    if not page_context or not isinstance(page_context, dict):
        return ""
    items = page_context.get("items")
    if items is None:
        items = [page_context]
    lines = []
    selections = []
    for item in items or []:
        if not isinstance(item, dict) or not item.get("type"):
            continue
        title = f"《{item['title']}》" if item.get("title") else ""
        ident = f" #{item['id']}" if item.get("id") else ""
        lines.append(f"{item['type']}{ident}{title}")
        sel = item.get("selection")
        if isinstance(sel, str) and sel.strip():
            raw_len = len(sel)
            clipped = sel[:SELECTION_MAX_CHARS] + ("…" if raw_len > SELECTION_MAX_CHARS else "")
            selections.append(f"[用户在当前编辑器中选中的文本（共 {raw_len} 字）：\n{clipped}\n]")
    extra = _custom_fields_context_lines(page_context)
    if not lines and not extra:
        return ""
    parts: List[str] = []
    if lines:
        parts.append("[用户当前所在页面：" + "；".join(lines) + "。问题里的'这个/当前'通常指它]")
    parts.extend(selections)
    parts.extend(extra)
    return "\n".join(parts)
