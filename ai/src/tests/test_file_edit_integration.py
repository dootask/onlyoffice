# tests/test_file_edit_integration.py
"""深度文件读写与活跃编辑器联动：技能裁剪、@file 安全拦截、文件结果卡片、选区上下文。不需要 Redis。"""

import asyncio
import pytest

from engine.cards import ShowCardTool, build_card, describe_show_card
from engine.doo import DOO_INDEX, check_args
from engine.prompts import SELECTION_MAX_CHARS, build_system_prompt, page_context_text
from engine.skills import Toolset, catalog, toolset_of


@pytest.mark.parametrize("args", [
    ["file", "outline", "88"],
    ["file", "read", "88", "--lines", "1:120", "--view", "markdown"],
    ["file", "attachment", "task_file", "305"],
    ["file", "patch", "88", "--base", "10", "--ops", '[{"op":"replace","old_text":"a","new_text":"b"}]'],
    ["file", "write", "88", "--base", "10", "--format", "markdown", "--content", "# 标题"],
    ["file", "create", "--name", "路线图", "--type", "mind", "--format", "mind_outline", "--content", "- 根节点"],
    ["file", "rollback", "88", "--to", "9"],
])
def test_file_skill_allows_deep_file_commands(args):
    assert check_args(args, Toolset(["file"])) is None


@pytest.mark.parametrize("args", [
    ["file", "write", "88", "--base", "0", "--content", "@/etc/passwd"],
    ["file", "write", "88", "--base", "0", "--content=@/app/.env"],
    ["file", "create", "--name", "a", "--content", "@-"],
    ["file", "patch", "88", "--base", "1", "--ops", "@/etc/hosts"],
    ["file", "patch", "88", "--base", "1", "--ops=@/tmp/ops.json"],
    ["page", "apply-draft", "--content", "@/etc/passwd"],
    ["page", "apply-draft", "--content=@/app/config"],
    ["file", "write", "88", "--base", "0", "--file", "/etc/passwd"],
    ["page", "apply-draft", "--file", "/etc/passwd"],
])
def test_at_file_and_local_file_flags_are_blocked(args):
    # 无论是否带员工技能，都绝不允许从插件容器读取本地文件
    assert check_args(args)
    assert check_args(args, Toolset(["file"], page=True))


def test_normal_content_and_page_editor_commands_allowed():
    ts = Toolset(["file"], page=True)
    # 正文中间包含 @（如邮箱或提及）应正常放行
    assert check_args(["file", "write", "88", "--base", "0", "--content", "联系 alice@example.com"], ts) is None
    assert check_args(["page", "editor-state", "--entity-type", "file", "--entity-id", "88"], ts) is None
    assert check_args([
        "page", "apply-draft",
        "--mode", "replace_selection",
        "--content", "<p>润色后的段落</p>",
        "--review",
        "--reason", "精简措辞",
    ], ts) is None
    assert check_args([
        "page", "office-exec", "excel_format_table",
        "--params", '{"scheme":"blue"}',
    ], ts) is None
    # 未绑定浏览器会话时 page 命令仍被拒绝
    assert check_args(["page", "editor-state"], toolset_of({"employee": {"skills": ["file"]}}))
    assert check_args(["page", "office-exec", "excel_format_table"], toolset_of({"employee": {"skills": ["file"]}}))


def test_file_skill_prompt_and_cards_metadata():
    ts = Toolset(["file"])
    assert ts.cards == frozenset({"file_diff_preview", "file_updated"})
    prompt = build_system_prompt({"kind": "bot", "employee": {"name": "文档助手", "skills": ["file"]}}, rag_enabled=False)
    assert "doo file outline" in prompt
    assert "doo page editor-state" in prompt
    assert "file_diff_preview" in prompt
    assert "file_updated" in prompt
    assert "version_conflict" in prompt
    assert "office_editing_active" in prompt

    items = {item["key"]: item for item in catalog([])}
    assert items["file"]["cards"] == ["file_diff_preview", "file_updated"]

    # DOO_INDEX 同步覆盖新命令
    assert "outline|read|attachment" in DOO_INDEX
    assert "patch|write|rollback" in DOO_INDEX
    assert "editor-state|apply-draft|office-exec" in DOO_INDEX
    assert "doo page office-exec" in prompt
    assert "excel_pivot_table" in prompt
    assert "office_macro" in prompt


def test_file_diff_preview_card_save_and_draft():
    save_card = build_card({
        "card": "file_diff_preview",
        "title": "修改预览",
        "file_id": 88,
        "name": "Q4 规划.md",
        "base_version_id": 12,
        "summary": "补充风险评估章节",
        "operations": [{"op": "append", "content": "\n## 风险评估\n- 依赖排期"}],
        "diff": {"added_lines": 2, "removed_lines": 0, "unified": "+## 风险评估\n+- 依赖排期"},
    }, "c_diff_1")
    assert save_card["card"] == "file_diff_preview"
    assert save_card["data"]["target"] == "save"
    assert save_card["data"]["base_version_id"] == 12
    assert len(save_card["data"]["operations"]) == 1
    assert save_card["data"]["diff"]["added_lines"] == 2
    assert "Q4 规划.md" in save_card["fallback"] and "+2 / -0" in save_card["fallback"]

    draft_card = build_card({
        "card": "file_diff_preview",
        "file_id": 88,
        "name": "Q4 规划.md",
        "target": "draft",
        "draft_content": "<p>更新后的正文</p>",
        "draft_mode": "replace_selection",
        "summary": "润色选区",
    }, "c_diff_2")
    assert draft_card["data"]["target"] == "draft"
    assert draft_card["data"]["draft_mode"] == "replace_selection"
    assert draft_card["data"]["draft_content"] == "<p>更新后的正文</p>"

    with pytest.raises(ValueError):
        build_card({"card": "file_diff_preview", "file_id": 88, "base_version_id": 1}, "bad_1")
    with pytest.raises(ValueError):
        build_card({"card": "file_diff_preview", "file_id": 88, "target": "draft"}, "bad_2")


def test_file_updated_card_and_allowed_cards_scope():
    updated = build_card({
        "card": "file_updated",
        "file_id": 88,
        "name": "Q4 规划.md",
        "version_id": 13,
        "prev_version_id": 12,
        "summary": "补充风险评估",
        "added_lines": 5,
        "removed_lines": 1,
    }, "c_upd_1")
    assert updated["card"] == "file_updated"
    assert updated["data"]["version_id"] == 13
    assert updated["data"]["prev_version_id"] == 12
    assert "版本 #13" in updated["fallback"]

    # 按技能裁剪卡片类型：只有 file 技能时不能发 batch_preview
    file_only = frozenset({"file_diff_preview", "file_updated"})
    desc = describe_show_card(file_only)
    assert "file_diff_preview" in desc and "file_updated" in desc and "batch_preview" not in desc

    tool = ShowCardTool(description=desc, allowed_cards=file_only)
    err_msg = asyncio.run(tool._arun(tool_call_id="c_denied", card="batch_preview", project_id=3, items=[{"name": "a"}]))
    assert "当前技能不支持卡片类型" in err_msg
    ok_msg = asyncio.run(tool._arun(tool_call_id="c_ok", card="file_updated", file_id=88, version_id=13, prev_version_id=12))
    assert "卡片已展示" in ok_msg


def test_page_context_text_includes_selection_and_truncates():
    txt = page_context_text({
        "items": [{
            "type": "file",
            "id": 88,
            "title": "Q4产品规划",
            "selection": "我们需要在第三季度前完成核心改造。",
        }]
    })
    assert "file #88《Q4产品规划》" in txt
    assert "用户在当前编辑器中选中的文本（共 17 字）" in txt
    assert "我们需要在第三季度前完成核心改造。" in txt

    long_sel = "测" * (SELECTION_MAX_CHARS + 50)
    clipped = page_context_text({"items": [{"type": "file", "id": 88, "title": "长文", "selection": long_sel}]})
    assert f"共 {SELECTION_MAX_CHARS + 50} 字" in clipped
    assert "…" in clipped
