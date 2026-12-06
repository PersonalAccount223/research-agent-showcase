from contextvars import ContextVar
from typing import Optional

# 存储当前会话对应的文件夹
_session_dir_ctx: ContextVar[Optional[str]] = ContextVar("session_dir", default=None)

# 存储当前会话对应的websocket
_thread_id_ctx: ContextVar[Optional[str]] = ContextVar("thread_id", default=None)


def set_session_context(path: str):
    """
    1. 执行主智能体（使用 async/await 异步 + astream 流式输出，支持多客户端高并发请求）
    2. 初始化会话与隔离环境（生成唯一 thread_id，为当前请求创建独立的 session_dir 工作目录并处理上传文件）
    3. 绑定协程/线程上下文（通过 ContextVar 注入 thread_id 和 session_dir，确保多客户端并发时不串线）
    4. 注入记忆配置与环境提示词（在 config 中传入 thread_id 供 MemorySaver 隔离记忆，并在用户问题中拼接工作目录约束）
    5. 流式解析并实时上报前端（遍历 main_agent.astream() 返回的 chunk，通过 _process_stream_chunk 提取子智能体委派与最终回复推送给前端）
    6. 异常兜底与上下文清理（try/except 捕获执行异常并上报，finally 中调用 reset_session_context 重置 ContextVar 防止上下文污染）
    """
    return _session_dir_ctx.set(path)


def get_session_context() -> Optional[str]:
    """
    获取当前请求链路的会话目录。
    可以在任何深层调用的工具函数中直接使用，无需层层传递参数。
    """
    return _session_dir_ctx.get()


def set_thread_context(thread_id: str):
    """
    设置当前请求链路的 Thread ID。
    """
    return _thread_id_ctx.set(thread_id)


def get_thread_context() -> Optional[str]:
    """
    获取当前请求链路的 Thread ID。
    """
    return _thread_id_ctx.get()


def reset_session_context(session_token, thread_token=None):
    """
    清理/重置上下文。
    通常在请求处理结束 (finally 块) 中调用，防止内存泄漏或污染后续请求。
    """
    _session_dir_ctx.reset(session_token)
    if thread_token:
        _thread_id_ctx.reset(thread_token)
