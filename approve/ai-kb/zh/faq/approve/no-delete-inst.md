---
id: approve.no-delete-inst.faq
title: 能删除审批单吗
type: faq
feature: approve
scope: end-user
locale: zh
aliases:
  - 删除审批单
  - 怎么删审批
  - 删掉申请记录
  - 清除审批
  - 删除审批记录
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 approve 插件
negative:
  - 普通用户不能删除审批单
  - 审批中、已通过、已归档的审批单不能直接删除；需先由管理员作废后再删除
  - 删除不可恢复，会一并清理该审批单的表单记录、评论和独占附件
last_verified: v1.11.0
---

# 能删除审批单吗

## 问题
想把某张已发起的审批单删掉，找不到删除入口。

## 结论
**仅审批管理员**可以删除审批单，且为防止误删正式生效或正在流转的记录，**仅允许删除「已作废 / 已撤回 / 已驳回」状态的审批单**。普通用户无法删除审批单。

## 怎么清理测试单或无效记录
1. 打开「应用」→「审批」→「审批管理」
2. 如果目标审批单仍处于「审批中」或「已通过」，先点进详情执行「作废审批」（详见 [[approve.void.howto]]）
3. 对「已作废 / 已撤回 / 已驳回」的审批单，可在列表操作栏或详情页点击「删除审批」并二次确认
4. 删除后不可恢复，关联的审批记录、评论和该单独占的本地附件会一并清理，列表、统计与导出中不再显示

## 撤回与作废的区别
- **撤回**：发起人在无人处理前可撤回，记录保留为「已撤回」，详见 [[approve.withdraw.howto]]
- **作废**：管理员可对审批中或已通过的单据填写原因后作废，保留完整历史供审计，详见 [[approve.void.howto]]
- **删除**：仅管理员对已作废 / 已撤回 / 已驳回单据执行彻底清理

## 模板与备份的删除
能被删除的是**审批模板**（管理员在「模板管理」里操作，有二次确认），删除模板不影响已经发起的审批单。详见 [[approve.design-template.howto]]。
管理员也可以删除备份文件，这不会删除当前审批数据，详见 [[approve.backup.howto]]。

## 相关
- 撤回审批：[[approve.withdraw.howto]]
- 设计 / 删除模板：[[approve.design-template.howto]]
- 审批单状态：[[approve.instance-status.concept]]
