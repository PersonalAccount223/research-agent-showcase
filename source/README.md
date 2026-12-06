# 智研平台源码

这是从本地完整项目整理的源码副本。保留主从 Agent、会话上下文、WebSocket 消息、工具实现、提示词和原项目的浏览器界面。

| 想看什么 | 入口 |
| --- | --- |
| 主控、三个子 Agent 和会话状态 | [主 Agent](agent/main_agent.py)、[子 Agent](agent/subagents/)、[上下文](api/context.py) |
| 任务生命周期、上传和流式消息 | [FastAPI](api/server.py)、[事件监控](api/monitor.py) |
| 网页检索、知识库、数据库和报告交付 | [工具目录](tools/)、[提示词](prompt/prompts.yaml) |
| 原项目浏览器界面 | [HTML](frontend/index.html)、[事件消费](frontend/app.js) |

## 本地启动

在 `source` 目录下安装 Python 3.12 依赖，将 `.env.example` 复制为 `.env` 并填写自己的模型、Tavily、RAGFlow 和数据库配置。数据库可用 [虚构样例](fixtures/research_demo.sql) 初始化，再为工具配置只读账号。RAGFlow 需要至少配置一个可用的聊天助手。PDF 导出使用 Windows 上的 Word。

```powershell
conda run -n py312 python -m pip install -r requirements.txt
Copy-Item .env.example .env
conda run -n py312 python -m uvicorn api.server:app --host 127.0.0.1 --port 8000
```

启动后打开 `http://127.0.0.1:8000/`。原项目 API 面向本机，没有面向公网用户的身份认证。无需配置服务的版本见 [静态演示](../docs/index.html)。
