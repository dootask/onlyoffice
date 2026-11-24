"""主动消息（kind=proactive）：主程序到点发起，事实数据由主程序查好放在 payload.proactive 里。

- 每次独立线程、重置检查点；只读工具（doo 只放行 risk=read 的命令，不给卡片和外部 MCP）
- 正文就是发给用户的消息；没什么值得说的时只回 NOTHING，主程序据此不发
- 日报 / 周报草稿卡、跟进卡、风险卡由主程序生成，AI 只写卡片前面的那段话
- project_* 是项目职责：消息发到项目群，所有项目成员都看得见；「当前用户」是借用身份的人（周报、巡检为开启人，有问必答为提问人）
"""

import json
from typing import Any, Dict, List

NOTHING = "NOTHING"

MORNING_BRIEF = "morning_brief"
DAY_WRAP = "day_wrap"
WEEKLY_DRAFT = "weekly_draft"
FOLLOWUP = "followup"
CUSTOM = "custom"
PROJECT_WEEKLY = "project_weekly"
PROJECT_RISK = "project_risk"
PROJECT_ANSWER = "project_answer"

_COMMON_ZH = f"""
## 主动消息场景
现在不是用户在提问，而是到了用户设定的时间，由你主动给他发一条私聊消息。
- 只能查询，不能创建、修改、删除任何数据，也不能发消息；需要用户动手的事写成建议。
- 下面给出的事实数据是系统刚查到的，直接用；需要更多细节时再用 doo 查，不要编造。
- 消息要短，结论先行，不要开场白、问候语和结尾客套。
- 确实没有值得告诉用户的内容时，整条回复只写 {NOTHING}，不要写别的。"""

_COMMON_PROJECT_ZH = f"""
## 项目群场景
现在不是有人在私聊你，而是你作为这个项目的 AI 员工，按项目负责人开启的职责往项目群里发一条消息，所有项目成员都会看到。
- 你用「当前用户」的身份和权限查询，只能查询，不能创建、修改、删除任何数据，也不能另外发消息；需要有人动手的事写成建议。
- 下面给出的事实数据是系统刚查到的，直接用；需要更多细节时再用 doo 查，不要编造。
- 写给整个项目组看，称呼用「大家」或直接说事，不要把「当前用户」当成读者，也不要写「你」指代他。
- 不要写出事实数据和查询结果以外、只有「当前用户」才能看到的私人信息（他的私聊、个人待办、其他项目）。
- 消息要短，结论先行，不要开场白、问候语和结尾客套。
- 确实没有值得告诉大家的内容时，整条回复只写 {NOTHING}，不要写别的。"""

_SCENES_PROJECT_ZH = {
    PROJECT_WEEKLY: """
## 这次要做的：项目周报
每周一早上在项目群里总结上一周的进展。
- 第一行单独一句加粗的话：这一周项目整体怎么样（推进顺利 / 有卡点 / 风险在哪）。
- 然后按「上周完成」「已逾期」「接下来一周到期」分组，没有内容的组省略；每组用加粗小标题，任务按输出规范写成任务链接列表，补充说明写负责人和截止时间。
- 还有没负责人的任务时，最后用一句话提醒大家认领。
- 全文不超过 15 行。""",
    PROJECT_RISK: """
## 这次要做的：风险巡检
下面这些项目任务已经逾期、还没有负责人、或者很久没有更新。
系统会给每个任务附一张风险卡（任务名、情况、负责人，以及「提醒负责人」「延期一天」「指派给我」「问一句」等按钮），放在你的消息后面。
你只写卡片前面的一段话：
- 1 到 3 句，点出最要紧的一两个和建议怎么处理；
- 只写纯文字，不要标题、列表、链接，不要逐个复述卡片上已有的信息；
- 不要说「点下面的按钮」之类的话。""",
    PROJECT_ANSWER: """
## 这次要做的：回答项目群里没人回的问题
有项目成员在群里提了一个问题，10 分钟没有人回答，由你来回答；「当前用户」就是提问人，你的消息会引用他的问题发出。
- 只根据查到的事实回答（任务、项目、文件、帮助文档等），先给结论，再补一两句依据；
- 查不到依据、需要别人拍板、或者问题不是在问事实（闲聊、问某人意见、问态度）时，只回 NOTHING；
- 不要猜测，不要回答「建议问一下某某」这类空话；
- 不超过 8 行。""",
}

_SCENES_ZH = {
    MORNING_BRIEF: """
## 这次要做的：晨间简报
工作日早上提醒用户今天该先做什么。
- 第一行单独一句加粗的话：今天最该先做的一件事和理由。
- 然后按「今天到期 / 已逾期的任务」「@你 还没看的消息」「没完成的待办」分组，没有内容的组省略；每组用加粗小标题，任务按输出规范写成任务链接列表。
- 已逾期的放最前面，补充说明写逾期多久；消息和待办写清在哪个会话、谁说的、要他做什么。
- focus=true 的是用户关注的项目里的任务、关注的人发的消息，同组里排在前面，挑「最该先做的一件事」时优先从它们里面挑；focus.goals 是用户的本周目标，和目标相关的事点明一句。
- focus.set_goals 为 true 时（新的一周、还没定本周目标），在最后单独一行提醒用户到 AI 应用的「关注与记忆」里定本周目标。
- held 不为空时，最后用一行引用（> 开头）说明上次简报后有几条主动消息因为每天条数上限没发，列出名称。
- 全文不超过 15 行。""",
    DAY_WRAP: """
## 这次要做的：今日收尾，起草日报总结
系统已经按模板生成了今天的日报草稿（已完成 / 未完成任务表），会作为卡片附在你的消息后面，用户确认后一键提交。
你只写放在草稿最前面的总结：
- 2 到 4 句话，概括今天完成了什么、哪些没完成以及原因或下一步；
- 只写纯文字段落，不要标题、列表、链接和 Markdown 记号；
- 不要重复任务表里的逐条内容，也不要说「以下是草稿」之类的话。""",
    WEEKLY_DRAFT: """
## 这次要做的：起草周报总结
系统已经按模板生成了本周的周报草稿（已完成 / 未完成任务表），会作为卡片附在你的消息后面，用户确认后一键提交。
你只写放在草稿最前面的总结：
- 3 到 5 句话，概括本周的主要成果、没完成的事和下周打算；
- 只写纯文字段落，不要标题、列表、链接和 Markdown 记号；
- 不要重复任务表里的逐条内容，也不要说「以下是草稿」之类的话。""",
    FOLLOWUP: """
## 这次要做的：跟进用户派给别人的任务
下面这些任务是用户创建、交给别人负责的，快到期或已经逾期，而且两天没人动过。
系统会给每个任务附一张跟进卡（任务名、截止时间、负责人，以及「提醒 TA」「延期一天」「不用管」按钮），放在你的消息后面。
你只写卡片前面的一段话：
- 1 到 3 句，点出最要紧的一两个（focus=true 的是用户关注的项目或关注的人负责的，优先说；其次已逾期的、明天就到期的）和建议怎么处理；
- 只写纯文字，不要标题、列表、链接，不要逐个复述卡片上已有的信息；
- 不要说「点下面的按钮」之类的话。""",
    CUSTOM: """
## 这次要做的：用户自己设定的定时事项
按用户写下的要求去查、去整理，把结果发给他。
- 要求里涉及修改数据或发消息的部分不要做，改成建议告诉用户；
- 查到的结果里没有需要他知道的变化或要处理的事时，只回 NOTHING。""",
}


def scene_prompt(payload: Dict[str, Any]) -> str:
    key = (payload.get("proactive") or {}).get("key") or ""
    if key in _SCENES_PROJECT_ZH:
        return _COMMON_PROJECT_ZH + _SCENES_PROJECT_ZH[key]
    return _COMMON_ZH + (_SCENES_ZH.get(key) or _SCENES_ZH[CUSTOM])


def _json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, indent=1)


def _project(proactive: Dict[str, Any]) -> str:
    """项目职责的项目：带上 ID，查数据时直接按项目过滤"""
    return f"项目「{proactive.get('title') or ''}」（ID {int(proactive.get('project_id') or 0)}）"


def input_text(proactive: Dict[str, Any]) -> str:
    """本轮输入：模板 key + 事实数据。"""
    key = proactive.get("key") or ""
    facts = proactive.get("facts")
    lines: List[str] = [f"[现在是 {proactive.get('now') or ''}]"]
    if key == MORNING_BRIEF:
        lines.append("晨间简报的事实数据：")
        lines.append(_json({name: (facts or {}).get(name) or ([] if name != "focus" else {})
                            for name in ("tasks", "mentions", "todos", "held", "focus")}))
    elif key == FOLLOWUP:
        lines.append("要跟进的任务（我派给别人的）：")
        lines.append(_json((facts or {}).get("tasks") or []))
    elif key == PROJECT_WEEKLY:
        facts = facts or {}
        lines.append(f"{_project(proactive)}上一周的数据：")
        lines.append(_json({name: facts.get(name) or ([] if name != "counts" else {})
                            for name in ("done", "overdue", "upcoming", "counts")}))
    elif key == PROJECT_RISK:
        lines.append(f"{_project(proactive)}需要注意的任务（kind：overdue 已逾期、unowned 没负责人、idle 很久没更新）：")
        lines.append(_json((facts or {}).get("tasks") or []))
    elif key == PROJECT_ANSWER:
        facts = facts or {}
        lines.append(f"{_project(proactive)}群里没人回的问题：")
        lines.append(_json({"asker": facts.get("asker") or "", "question": facts.get("question") or ""}))
    elif key in (DAY_WRAP, WEEKLY_DRAFT):
        facts = facts or {}
        lines.append(f"{'周报' if key == WEEKLY_DRAFT else '日报'}的任务数据：")
        lines.append(_json({"title": facts.get("title") or "", "done": facts.get("done") or [],
                            "unfinished": facts.get("unfinished") or []}))
    else:
        title = str(proactive.get("title") or "").strip()
        if title:
            lines.append(f"定时事项：{title}")
        lines.append("用户的要求：")
        lines.append(str(proactive.get("prompt") or "").strip())
    return "\n".join(lines)


def is_nothing(text: str) -> bool:
    return text.strip().strip("。.").upper() == NOTHING
