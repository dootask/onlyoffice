"""任务自定义字段 AI 侧集成单元测试：命令白名单、技能裁剪、批量卡、上下文与 AI 员工。"""

from engine.cards import build_card
from engine.doo import check_args
from engine.prompts import page_context_text
from engine.skills import Toolset
from engine.task_work import input_text


def test_field_commands_by_skill():
    task_ts = Toolset(["task"])
    for args in (
        ["field", "list", "--project", "5"],
        ["field", "usage", "12"],
        ["field", "create", "--project", "5", "--name", "客户等级", "--type", "select"],
        ["field", "update", "12", "--project", "5", "--required=true"],
        ["field", "toggle", "1", "--project", "5", "--enabled=false"],
        ["field", "delete", "12"],
        ["field", "move-preview", "100", "--project", "8"],
    ):
        assert check_args(args, task_ts) is None

    for readonly_skill in ("project", "report", "follow_up"):
        ts = Toolset([readonly_skill])
        assert check_args(["field", "list", "--project", "5"], ts) is None
        assert check_args(["field", "create", "--name", "x", "--type", "text"], ts)
        assert check_args(["field", "delete", "12"], ts)

    assert check_args(["field", "list"], Toolset(["message"]))
    assert check_args(["field", "delete", "12", "--yes=1"])


def test_batch_preview_card_passes_custom_fields():
    card = build_card(
        {
            "card": "batch_preview",
            "project_id": 5,
            "project_name": "CRM",
            "items": [
                {
                    "name": "对接银行",
                    "end_at": "2026-12-20 18:00",
                    "custom_fields": {
                        "客户等级": "VIP",
                        "预估工时": 8,
                        "标签组": ["政企", "加急"],
                        "空值过滤": None,
                        "空串过滤": "",
                    },
                }
            ],
        },
        "c1",
    )
    item = card["data"]["items"][0]
    assert item["custom_fields"] == {
        "客户等级": "VIP",
        "预估工时": 8,
        "标签组": ["政企", "加急"],
    }
    assert "客户等级: VIP" in card["fallback"]
    assert "预估工时: 8" in card["fallback"]


def test_page_context_text_includes_custom_fields():
    ctx_task = {
        "type": "task",
        "id": 100,
        "title": "对接银行",
        "task_custom_fields": [
            {"field_id": 15, "name": "客户等级", "type": "select", "required": True, "display": "VIP"},
            {"field_id": 16, "name": "预算", "type": "number", "required": False, "display": ""},
        ],
    }
    text = page_context_text(ctx_task)
    assert "task #100《对接银行》" in text
    assert "客户等级（必填）：VIP" in text
    assert "预算：未填" in text

    ctx_project = {
        "project_custom_fields": [
            {"field_id": 15, "name": "客户等级", "type": "select", "required": True},
            {"field_id": 16, "name": "预估工时", "type": "number", "required": False},
        ]
    }
    ptext = page_context_text(ctx_project)
    assert "当前项目的自定义字段定义" in ptext
    assert "客户等级（select，必填）" in ptext
    assert "预估工时（number）" in ptext


def test_task_work_input_includes_custom_fields():
    text = input_text({
        "task_id": 7,
        "name": "竞品调研",
        "project_id": 3,
        "project": "官网",
        "mode": "start",
        "now": "2026-12-08 14:00 Tuesday",
        "custom_fields": [
            {"field_id": 15, "name": "客户等级", "type": "select", "required": True, "display": "VIP"},
            {"field_id": 16, "name": "预估工时", "type": "number", "required": False, "display": "8 小时"},
        ],
    })
    assert '"客户等级"' in text
    assert '"VIP"' in text
    assert '"8 小时"' in text
