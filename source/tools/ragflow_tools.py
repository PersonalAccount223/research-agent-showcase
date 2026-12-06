
from ragflow_sdk import RAGFlow  # 时线raq服务的客户端
from tools.rag_config import _load_ragflow_env
from api.monitor import monitor
from requests.exceptions import ConnectionError as RequestsConnectionError

# 创建一个ragflow的客户端

api_key, base_url = _load_ragflow_env()
ragflow_client = RAGFlow(api_key=api_key, base_url=base_url)
# get_assistant_list 获取聊天助手 和 知识库信息


def get_assistants_list() -> str:
    """查询可用的 RAGFlow 聊天助手，返回助手名称、功能介绍及关联知识库。"""
    # 埋点，告诉前端哪个工具被调用了
    monitor.report_tool(tool_name="ragflow聊天助手列表查询工具：get_assistants_list")
    try:


        chat_list = ragflow_client.list_chats()
        count_chat_info = ""

        for chat in chat_list:
            dataset_names = []
            for dataset_id in chat.dataset_ids:
                datasets = ragflow_client.list_datasets(
                    id=dataset_id, page=1, page_size=10
                )
                for dataset in datasets:
                    dataset_names.append(dataset.name)
            # 拼接助手和知识库信息
            count_chat_info += f"助手名称:{chat.name},功能介绍：{chat.description},关联的知识库：{', '.join(dataset_names)   }"  # pyright: ignore[reportAttributeAccessIssue]
    except RequestsConnectionError as exc:
        raise RuntimeError(f"无法连接 RAGFlow（{base_url}），请检查服务是否启动及端口配置。") from exc

    return count_chat_info

def ask_question(chat_name, question) -> str:
    """
    对某个助手进行提问 1、创建一个会话 2、 提问 3、 关闭会话
    注意：调用此工具前，必须先调用get_assistants_list 获得可用助手列表
    :param chat_name: 助手名称
    :param question: 问题
    :return: 回答
    """
    # 埋点，告诉前端哪个工具被调用了
    monitor.report_tool(tool_name="ragflow聊天工具：ask_question")


    chats = ragflow_client.list_chats(name=chat_name)
    if not chats:
        available_names = ", ".join(chat.name for chat in ragflow_client.list_chats())
        raise ValueError(
            f"未找到聊天助手：{chat_name}。可用助手：{available_names or '无'}"
        )
    use_chat = chats[0]

    session = use_chat.create_session(name="temp_session_ask")
    try:

        parts = []
        for part in session.ask(question, stream=True):
            if part.content:
                parts.append(part.content)
        result = "".join(parts)
        if not result.strip():
            raise RuntimeError("助手未返回有效回答，请检查模型配置和服务日志。")
        return result
    except Exception as e:
        print(f"Error occurred while asking question: {e}")
        raise
    finally:

        use_chat.delete_sessions(
            ids=[session.id]  # pyright: ignore[reportArgumentType]
        )
