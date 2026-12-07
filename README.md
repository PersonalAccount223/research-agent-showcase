# 智研平台 · 多源调研 Agent

针对一个经营调研问题，主控分派公开资料、知识库和数据库三类取证任务，汇总证据并生成可回溯来源的报告。

**[核心源码](source/README.md) · [系统截图](assets/system-frontend.png) · [在线演示](https://personalaccount223.github.io/research-agent-showcase/) · [项目复盘](#项目复盘)**

打开演示即可查看两份经营调研报告、核对证据并下载 Markdown。切换到「执行过程」可回看并行取证和证据补查。克隆后也可以直接打开 `docs/index.html`，用模拟数据在浏览器离线运行。

![智研平台原前端，显示调研对话、执行事件和报告文件](assets/system-frontend.png)

上图为原项目的 DeepSearch 前端，使用模拟 WebSocket 和 API 响应截取。[在线演示界面截图](assets/workflow.png)

```mermaid
flowchart LR
    Q[调研问题] --> S[主控 Agent]
    S --> W[公开检索]
    S --> K[知识库]
    S --> D[数据库]
    W --> E[汇总证据]
    K --> E
    D --> E
    E -->|有证据缺口| S
    E --> R[带来源的调研报告]
```

本地完整项目用 DeepAgents、LangGraph 和 FastAPI 实现。三个子 Agent 分别连接 Tavily、RAGFlow 和 MySQL。服务以 `thread_id` 关联 WebSocket 消息和会话工作目录，并在任务运行期间按会话防重。

## 项目复盘

调研结论依赖不同来源的证据。例如评估是否扩量，公开资料可以提供流量变化，知识库可以提供判断条件，数仓可以提供订单和退款数据。架构把这些任务分给不同子 Agent，由主控统一收集结果。 [主控与子 Agent 编排](source/agent/main_agent.py)

前端通过 WebSocket 接收任务进度，后端用会话 ID 关联执行事件、上传文件和生成的报告。演示用两条案例展示证据齐全与缺少关键数据的路径。 [API 与 WebSocket 实现](source/api/server.py) · [会话上下文](source/api/context.py)
