import os
import sys
from pathlib import Path
from dotenv import load_dotenv

# 直接运行本文件时，Python 只会把 sql 目录加入模块搜索路径。
project_root = Path(__file__).resolve().parents[1]
if str(project_root) not in sys.path:
    sys.path.insert(0, str(project_root))

from api.monitor import monitor
from mysql.connector import connect, Error
from typing import Annotated, List, cast
from langchain_core.tools import tool

# 点击运行当前文件时，以项目 .env 为准，避免终端里残留的 MYSQL_* 覆盖配置。
load_dotenv(project_root / ".env", override=__name__ == "__main__")


# 加载配置文件方便后续使用
def get_db_config():
    """Get database configuration from environment variables."""
    config = {
        "host": os.getenv("MYSQL_HOST", "localhost"),
        "port": int(os.getenv("MYSQL_PORT", "3306")),
        "user": os.getenv("MYSQL_USER"),
        "password": os.getenv("MYSQL_PASSWORD"),
        "database": os.getenv("MYSQL_DATABASE"),
        "charset": os.getenv("MYSQL_CHARSET", "utf8mb4"),
        "collation": os.getenv("MYSQL_COLLATION", "utf8mb4_unicode_ci"),
        "autocommit": True,
        "sql_mode": os.getenv("MYSQL_SQL_MODE", "TRADITIONAL"),
    }
    # 移除 None 值（核心必要操作）
    config = {k: v for k, v in config.items() if v is not None}

    # 补充：校验核心配置是否存在（可选但推荐）
    required_keys = ["user", "password", "database"]
    missing_keys = [k for k in required_keys if k not in config]
    if missing_keys:
        raise ValueError(f"缺失数据库核心配置：{', '.join(missing_keys)}")

    return config


@tool
def list_sql_tables() -> str:
    """
    查询当前数据库中所有可用的表，方便后续自定义sql查询
    :return: 表名列表字符串
    """

    monitor.report_tool(tool_name="list_sql_tables", args={})
    config = get_db_config()






    # 确保捕捉异常，返回异常提示，避免直接报错
    try:
        with connect(**config) as conn:
            with conn.cursor() as cursor:
                sql = "show tables"
                cursor.execute(sql)
                tables = cast(list[tuple[str]], cursor.fetchall())
                if not tables:
                    return "当前数据库中没有可用的表。"
                table_names = [table[0] for table in tables]
                return f"当前数据库中可用的表有: {','.join(table_names)}"
    except Error as e:
        return f"数据库操作异常: {e}"


@tool
def get_table_data(table_name: str) -> str:
    """读取指定数据库表的前 100 行数据，返回包含列名的 CSV 文本。"""
    monitor.report_tool(tool_name="get_table_data", args={"table_name": table_name})
    config = get_db_config()
    try:
        with connect(**config) as conn:
            with conn.cursor() as cursor:
                sql = f"select * from {table_name} limit 100"
                cursor.execute(sql)
                description = cursor.description
                if not description:
                    return f"表 {table_name} 中没有数据。"
                columns = [desc[0] for desc in description]
                rows = cursor.fetchall()
                results = [",".join(map(str, row)) for row in rows]
                header_str = ",".join(columns)
                data_str = "\n".join(results)
                return f"{header_str}\n{data_str}"
    except Error as e:
        return f"数据库操作异常: {e}"


@tool
def execute_sql_query(
    query: Annotated[str, "要执行的 SQL 查询语句"],
) -> Annotated[str, "查询结果或成功消息"]:
    """在 MySQL 数据库上执行自定义 SQL 查询。用于复杂查询、联接或特定数据检索。"""
    monitor.report_tool("数据库查询工具")
    # 获取数据库连接配置（账号、密码、库名等）
    config = get_db_config()
    try:
        # 前置校验：确保核心数据库配置（账号、密码、库名）完整
        if not all(
            [config.get("user"), config.get("password"), config.get("database")]
        ):
            return "错误：数据库配置缺失（请检查账号、密码、数据库名）。"
        # 建立数据库连接（with 语句自动管理连接生命周期，无需手动关闭）
        with connect(**config) as conn:
            # 创建游标对象（执行 SQL、获取结果/影响行数的核心对象）
            with conn.cursor() as cursor:
                # 执行传入的自定义 SQL 语句
                cursor.execute(query)

                # cursor.description 不为空 → 是查询类语句（DQL：SELECT/SHOW 等）
                if cursor.description is not None:
                    # 提取查询结果的列名（用于构造返回表头）
                    columns = [desc[0] for desc in cursor.description]
                    # 提取查询结果的所有行数据（元组列表格式）
                    rows = cursor.fetchall()

                    # 处理查询结果为空的情况（有列名但无数据）
                    if not rows:
                        return (
                            f"查询执行成功，无数据返回。涉及列名：{', '.join(columns)}"
                        )

                    # 构造 CSV 格式的返回结果（表头+数据行）
                    result_lines = []
                    result_lines.append(",".join(columns))  # 追加表头
                    for row in rows:
                        # 每行数据转字符串后用逗号分隔，避免类型拼接报错
                        result_lines.append(",".join(map(str, row)))

                    # 返回完整的 CSV 格式查询结果
                    return "\n".join(result_lines)

                # cursor.description 为空 → 是修改类语句（DML：INSERT/UPDATE/DELETE 等）
                else:
                    # 返回修改操作的执行结果（受影响行数）
                    return f"SQL 执行成功，受影响行数：{cursor.rowcount}"

    # 捕获所有数据库操作异常，返回中文错误提示
    except Error as e:
        # logger.error(f"Failed to execute query: {str(e)}")  # 若有日志模块可启用
        return f"执行 SQL 失败：{str(e)}"
