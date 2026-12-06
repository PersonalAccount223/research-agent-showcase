from typing import Literal

from tavily import TavilyClient
import os
from pathlib import Path
from dotenv import load_dotenv
from langchain.tools import tool
from api.monitor import monitor

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

tavily_client = TavilyClient(api_key=os.getenv("TAVILY_API_KEY"))

@tool
def internet_search(
    query:str,
    topic:Literal["news","finance","general"],
    max_results:int=5,
    include_raw_content:bool=False,
):
    """
    使用Tavily API进行互联网搜索
    :param query: 搜索查询
    :param topic: 搜索主题，支持"news"、"finance"、"general"
    :param max_results: 最大返回结果数，默认5
    :param include_raw_content: 是否包含原始内容，默认False
    :return: 搜索结果字符串
    """
    # 每次调用工具，都会向前端推送调用进度
    monitor.report_tool(tool_name="网络搜索工具",
                        args={"query": query, "topic": topic, "max_results": max_results, "include_raw_content": include_raw_content})

    return tavily_client.search(
        query=query,
        topic=topic,
        max_results=max_results,
        include_raw_content=include_raw_content
    )
