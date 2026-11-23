"""主动消息（kind=proactive）：主程序到点发起，事实数据由主程序查好放在 payload.proactive 里。

- 每次独立线程、重置检查点；只读工具（doo 只放行 risk=read 的命令，不给卡片和外部 MCP）
- 正文就是发给用户的消息；没什么值得说的时只回 NOTHING，主程序据此不发
- 日报 / 周报草稿卡、跟进卡由主程序生成，AI 只写卡片前面的那段话
"""

import json
from typing import Any, Dict, List

NOTHING = "NOTHING"

MORNING_BRIEF = "morning_brief"
DAY_WRAP = "day_wrap"
WEEKLY_DRAFT = "weekly_draft"
FOLLOWUP = "followup"
CUSTOM = "custom"

_COMMON_ZH = f"""
## 主动消息场景
现在不是用户在提问，而是到了用户设定的时间，由你主动给他发一条私聊消息。
- 只能查询，不能创建、修改、删除任何数据，也不能发消息；需要用户动手的事写成建议。
- 下面给出的事实数据是系统刚查到的，直接用；需要更多细节时再用 doo 查，不要编造。
- 消息要短，结论先行，不要开场白、问候语和结尾客套。
- 确实没有值得告诉用户的内容时，整条回复只写 {NOTHING}，不要写别的。"""

_SCENES_ZH = {
    MORNING_BRIEF: """
## 这次要做的：晨间简报
工作日早上提醒用户今天该先做什么。
- 第一行单独一句加粗的话：今天最该先做的一件事和理由。
- 然后按「今天到期 / 已逾期的任务」「@你 还没看的消息」「没完成的待办」分组，没有内容的组省略；每组用加粗小标题，任务按输出规范写成任务链接列表。
- 已逾期的放最前面，补充说明写逾期多久；消息和待办写清在哪个会话、谁说的、要他做什么。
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
- 1 到 3 句，点出最要紧的一两个（比如已逾期的、明天就到期的）和建议怎么处理；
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
    return _COMMON_ZH + (_SCENES_ZH.get(key) or _SCENES_ZH[CUSTOM])


def _json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, indent=1)


def input_text(proactive: Dict[str, Any]) -> str:
    """本轮输入：模板 key + 事实数据。"""
    key = proactive.get("key") or ""
    facts = proactive.get("facts")
    lines: List[str] = [f"[现在是 {proactive.get('now') or ''}]"]
    if key == MORNING_BRIEF:
        lines.append("晨间简报的事实数据：")
        lines.append(_json({name: (facts or {}).get(name) or [] for name in ("tasks", "mentions", "todos", "held")}))
    elif key == FOLLOWUP:
        lines.append("要跟进的任务（我派给别人的）：")
        lines.append(_json((facts or {}).get("tasks") or []))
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
