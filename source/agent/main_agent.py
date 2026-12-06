import sys
from pathlib import Path

_project_root = str(Path(__file__).resolve().parent.parent)
if _project_root not in sys.path:
    sys.path.insert(0, _project_root)

from agent.subagents.knowledge_base_agent import knowledge_base_agent
from agent.subagents.database_query_agent import database_query_agent
from agent.subagents.network_search_agent import network_search_agent

from agent.prompts import main_agent_content

from tools.markdown_tools import generate_markdown
from tools.pdf_tools import convert_md_to_pdf
from tools.upload_file_read_tool import read_file_content

# 导入子智能体 主智能体提示词 工具

from deepagents import create_deep_agent
from agent.llm import model
from langgraph.checkpoint.memory import InMemorySaver

from api.monitor import monitor
import asyncio
import shutil

from api.context import set_session_context, reset_session_context, set_thread_context


main_agent = create_deep_agent(
    model=model,
    system_prompt=main_agent_content.get("system_prompt"),
    tools=[generate_markdown, convert_md_to_pdf, read_file_content],
    checkpointer=InMemorySaver(),
    subagents=[knowledge_base_agent, database_query_agent, network_search_agent],
)

project_root_path = Path(
    __file__
).parent.parent.resolve()  # 绝对地址，解析路径标识以及软链接


async def run_deep_agent(
    task_query,
    session_id,
):
    """
    task_query: 用户输入的任务查询
    session_id: 当前会话的唯一标识符
    """


    print(f"当前会话main_agent开始执行，当前会话ID: {session_id}")
    session_dir = project_root_path / "output" / f"session_{session_id}"
    session_dir.mkdir(
        parents=True, exist_ok=True
    )  # 创建文件夹，连同父级文件夹，已存在不报错
    session_dir_str = str(session_dir).replace(
        "\\", "/"
    )  # 转换为字符串并替换反斜杠为正斜杠
    relative_session_dir = str(session_dir.relative_to(project_root_path)).replace(
        "\\", "/"
    )  # 相对路径

    # 处理上传文件（upload / session_session_id）
    upload_dir_path = project_root_path / "upload" / f"session_{session_id}"
    if upload_dir_path.exists() and upload_dir_path.is_dir():
        filenames = [f.name for f in upload_dir_path.iterdir() if f.is_file()]
        # 将上传文件统一复制到output_dir 方便前端统一读取session_dir
        if filenames:
            for filename in filenames:
                shutil.copy2(upload_dir_path / filename, session_dir / filename)
            upload_info_prompt = f"已检测到上传文件: {', '.join(filenames)}，已复制到当前会话目录: {relative_session_dir}。优先使用工具（read_file_content ）读取并参考这些文件。"

    # 继续准备1.当前会话session对应的session_id session_dir  存储到contextVars 【后续工具获取，socket - 推送消息】 2.调用monitor给前端推送session_dir信息
    session_dir_token = set_session_context(session_dir_str)
    session_id_token = set_thread_context(session_id)

    monitor.report_session_dir(session_dir_str)  # 推送当前会话目录信息给前端

    # 执行main_agent
    config = {"configurable": {"thread_id": session_id}}
    # 构建提示词
    path_instructin = f"""
    【工作环境指令】
    工作目录: {relative_session_dir}，请在此目录下进行所有文件操作。
    【上传文件指令】    
    {upload_info_prompt if 'upload_info_prompt' in locals() else '未检测到上传文件。'}
    规则：
    1.请在工作目录下进行所有文件操作，禁止访问其他目录。
    2.请优先使用工具（read_file_content ）读取并参考上传文件
    3.文件名作为参数直接传递，例如 “file.txt”
    4.若存在上传文件，请先分析内容
    """
    try:
        async for chunk in main_agent.astream(
            {
                "messages": [
                    {
                        "role": "user",
                        "content": f"{path_instructin}\n\n【用户任务指令】\n{task_query}",
                    }
                ]
            },
            config=config,  # type: ignore
        ):
            for node_name, state in chunk.items():
                # node_name 是节点名，state 是该节点本次的状态更新。跳过没有消息字段的更新。
                if not state or "messages" not in state:
                    continue
                # 只查看这次更新的最后一条消息，后续分支只处理 model 节点的输出。
                messages = state["messages"]
                if messages and isinstance(messages, list):
                    last_msg = messages[-1]
                    if node_name == "model":
                        if last_msg.tool_calls:
                            for tool_call in last_msg.tool_calls:
                                """
                                tool_call: {
                                    "name": "task",
                                    "args": {
                                        subagent_type:
                                        description:
                                    }
                                """
                                # task 表示委派子智能体，将子智能体类型和任务描述作为进度推送。
                                if tool_call["name"] == "task":
                                    monitor.report_assistant(
                                        tool_call["args"]["subagent_type"],
                                        {
                                            "description": tool_call["args"][
                                                "description"
                                            ]
                                        },
                                    )
                        # 模型没有发起工具调用且输出了内容时，将内容作为任务结果推送。
                        elif last_msg.content:
                            print(f"主智能体输出: {last_msg.content}")
                            monitor.report_task_result(last_msg.content)

    except Exception as e:
        monitor._emit("error", f"主智能体执行异常: {str(e)}")

    finally:
        # 清理上下文
        reset_session_context(session_dir_token, session_id_token)
        print(f"当前会话main_agent执行结束，当前会话ID: {session_id}")
