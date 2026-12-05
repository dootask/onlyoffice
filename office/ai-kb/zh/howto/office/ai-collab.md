---
id: office.ai-collab.howto
title: 在 OnlyOffice 中使用 AI 右键菜单与原地协同
type: howto
feature: office
scope: end-user
locale: zh
aliases:
  - OnlyOffice 右键 AI 菜单怎么用
  - 用 AI 美化 Excel 表格和插图表
  - AI 给 Word 加批注和修订改写
  - 用 AI 生成数据透视表和 PPT
  - OnlyOffice 选中内容问 AI
related_tools: []
related_pages: [file]
prerequisites:
  - 应用市场已安装 office（OnlyOffice）与 AI 助手插件
  - 已在浏览器打开目标 Word / Excel / PPT 文件
negative:
  - 只读查看模式下右键「AI」菜单中的写操作会自动置灰，仅可使用分析、翻译与自由提问
  - 未安装或未对当前成员开放 AI 助手时，OnlyOffice 右键菜单不会显示「AI」入口
  - AI 宏兜底（office_macro）仅在 OnlyOffice 隔离文档沙箱内运行，无法访问外部网络或本地文件
last_verified: v1.11.0
---

# 在 OnlyOffice 中使用 AI 右键菜单与原地协同

## 入口
- 右键菜单：在已打开的 Word / Excel / PPT 画布内选中内容或点击目标区域后右键 →「AI」→ 选择对应快捷项。
- 浮窗对话：点击右下角 AI 浮窗（`Cmd+I` / `Ctrl+I`），浮窗自动带出当前选区字数与活动表/当前页上下文。

## 支持的原地操作
1. **Word**：右键可一键发起修订模式润色改写、精简提炼、美化样式排版、添加审阅批注、中英互译；对话中还可直接插入美化原生表格与调整段落行距缩进。
2. **Excel**：右键可一键蓝色主题美化表格、插入原生对比图表、分析当前表数据、生成新工作表原生数据透视表、应用三色色阶与异常值高亮；对话中还支持实时写公式、自动筛选与多列排序。
3. **PPT**：右键可优化当前页文案、基于当前页续写下一页、美化渐变背景；对话中还可直接插入美化表格、原生图表、复制或删除幻灯片。
4. **撤销与协同**：所有改动直接在当前 OnlyOffice 协同会话内实时生效，无需关闭编辑器，支持原生 `Ctrl+Z` 逐步撤销。

## 不支持
- 只读查看模式下不能执行写操作，右键菜单中的修改项会自动禁用。
- 未启用 AI 助手时不会挂载右键「AI」入口。
- 沙箱宏兜底仅能操作当前文档对象，不能联网拉取外部资源。

## 相关
- 是什么：[[office.concept]]
- 多人协作机制：[[office.collaboration.concept]]
- 插件元信息：[[office.plugin.concept]]
