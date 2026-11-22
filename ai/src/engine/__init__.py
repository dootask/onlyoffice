"""DooTask Agent 引擎：Run 生命周期、AG-UI 事件流、doo 执行与强制确认。

模块划分：
- events：AG-UI 事件构造、Redis Streams 事件日志、parts 归约与 Markdown 降级渲染
- store：Run 记录、并发与锁（Redis）
- doo：doo 执行工具（剥 --yes、needs_confirm → interrupt）
- agent：按档位组装 Agent（deep / compose）与提示词
- runner：执行一次 Run 段落（首次或 resume），把 LangGraph 流转成事件
- skills：员工技能库；usage：按员工、成员的用量日汇总
- api：/runs 接口；legacy：/invoke（Markdown 流）
"""
