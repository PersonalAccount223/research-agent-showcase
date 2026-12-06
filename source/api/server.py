import sys
import uuid
import asyncio
import uvicorn
from pathlib import Path
from fastapi import (
    HTTPException,
    FastAPI,
    WebSocket,
    WebSocketDisconnect,
    UploadFile,
    File,
    Form,
)
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from fastapi.staticfiles import StaticFiles
from typing import List
import shutil

# Add project root to sys.path
current_dir = Path(__file__).resolve().parent
project_root = current_dir.parent
if str(project_root) not in sys.path:
    sys.path.append(str(project_root))

# Import agent runner and monitor
# 注意：agent.main_agent 导入时会初始化 main_agent，这可能需要几秒钟
from agent.main_agent import run_deep_agent
from api.monitor import monitor, manager

app = FastAPI(title="DeepAgents API")

# 同源提供前端页面与资源，沿用现有 API。
frontend_dir = project_root / "frontend"
app.mount("/frontend", StaticFiles(directory=str(frontend_dir)), name="frontend_assets")


@app.get("/", include_in_schema=False)
async def frontend_index():
    return FileResponse(frontend_dir / "index.html")


running_tasks: dict[str, asyncio.Task] = {}


async def execute_task(query: str, thread_id: str):
    try:
        await run_deep_agent(query, thread_id)
    except Exception as exc:
        await manager.send_to_thread(
            {
                "type": "monitor_event",
                "event": "error",
                "message": f"任务执行异常: {exc}",
                "data": {},
            },
            thread_id,
        )
    finally:
        running_tasks.pop(thread_id, None)
        try:
            await manager.send_to_thread(
                {
                    "type": "monitor_event",
                    "event": "task_finished",
                    "message": "本次执行已结束",
                    "data": {},
                },
                thread_id,
            )
        except Exception:
            pass  # 前端断开不影响后台任务结束。


def validate_thread_id(thread_id: str):
    if (
        not thread_id
        or len(thread_id) > 128
        or any(
            char
            not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-"
            for char in thread_id
        )
    ):
        raise HTTPException(
            status_code=400, detail="会话 ID 仅支持字母、数字、下划线和连字符"
        )


output_dir = project_root / "output"
output_dir.mkdir(exist_ok=True)

# 定义上传目录 upload
upload_dir = project_root / "upload"
upload_dir.mkdir(exist_ok=True)

# 配置 CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class TaskRequest(BaseModel):
    query: str = Field(min_length=1, max_length=100000)
    thread_id: str | None = None


@app.post("/api/task")
async def run_task(request: TaskRequest):
    """
    智能体任务启动接口 (Run Agent Task)。

    目标：
    1. 接收用户的自然语言指令。
    2. 在后台异步启动 Agent 执行逻辑。
    3. 返回会话 ID，供前端通过 WebSocket 订阅实时进度。

    执行步骤：
    1. 获取或生成 thread_id。
    2. 触发异步任务 (asyncio.create_task)。
    3. 立即返回响应，不阻塞 HTTP 线程。

    Args:
        request (TaskRequest): 包含用户 query 和可选 thread_id 的请求体。
    """

    thread_id = request.thread_id or str(uuid.uuid4())
    validate_thread_id(thread_id)
    if not request.query.strip():
        raise HTTPException(status_code=400, detail="问题不能为空")
    if thread_id in running_tasks:
        raise HTTPException(status_code=409, detail="当前会话仍在执行，请等待完成")

    # 注意：这里简单的使用 asyncio.create_task 触发，由 main_agent 内部负责实时推送
    running_tasks[thread_id] = asyncio.create_task(
        execute_task(request.query, thread_id)
    )

    return {"status": "started", "thread_id": thread_id}


@app.post("/api/upload")
async def upload_files(files: List[UploadFile] = File(...), thread_id: str = Form(...)):
    """
    文件上传接口 (File Upload)。

    目标：
    1. 接收用户上传的一个或多个文件。
    2. 保存到 `upload/session_{thread_id}` 目录。
    3. 供 Agent 在后续任务中读取和分析。

    Args:
        files (List[UploadFile]): 文件对象列表。
        thread_id (str): 关联的任务会话 ID。
    """

    validate_thread_id(thread_id)
    if thread_id in running_tasks:
        raise HTTPException(status_code=409, detail="执行期间请勿上传文件")
    for file in files:
        name = file.filename or ""
        if not name or name in {".", ".."} or any(char in name for char in "/\\:"):
            raise HTTPException(status_code=400, detail="无效的上传文件名")
    target_dir = upload_dir / f"session_{thread_id}"
    target_dir.mkdir(parents=True, exist_ok=True)

    saved_files = []

    for file in files:
        file_path = target_dir / file.filename  # type: ignore
        # 使用二进制模式写入，支持各种文件格式 (图片、PDF、文本等)
        # shutil.copyfileobj 高效复制文件流，避免一次性加载大文件到内存
        with file_path.open("wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
        saved_files.append(file.filename)

    return {"status": "uploaded", "files": saved_files}


@app.get("/api/download")
async def download_file(path: str):
    """
    文件下载接口 (File Download)。

    目标：
    1. 根据绝对路径下载文件。
    2. 严格的安全检查，防止越权访问。

    Args:
        path (str): 文件的绝对路径 (通常从 list_files 接口获取)。
    """

    try:
        abs_path = Path(path).resolve()
        output_abs = output_dir.resolve()

        # 必须确保请求的文件在 output 目录下
        if not abs_path.is_relative_to(output_abs):
            return {"error": "拒绝访问: 只能下载输出目录下的文件"}
    except Exception:
        return {"error": "无效的路径参数"}

    if not abs_path.exists():
        return {"error": "文件不存在"}

    return FileResponse(abs_path, filename=abs_path.name)


@app.get("/api/files")
async def list_files(path: str):
    """
    文件列表查询接口 (File Explorer)。

    目标：
    1. 列出指定目录下的所有生成文件。
    2. 提供文件元数据（大小、时间、下载链接）。
    3. 严格的安全检查，防止路径遍历攻击。

    Args:
        path (str): 目标目录的绝对路径 (必须在 output 目录下)。
    """

    print(f"[DEBUG] 请求文件列表: {path}")

    try:

        abs_path = Path(path).resolve()
        output_abs = output_dir.resolve()

        if not abs_path.is_relative_to(output_abs):
            print(f"[ERROR] 拒绝访问: {abs_path} 不在 {output_abs} 目录下")
            return {"error": "拒绝访问: 只能访问输出目录下的文件"}

    except Exception as e:
        print(f"[ERROR] 路径解析失败: {e}")
        return {"error": f"路径无效: {e}"}

    if not abs_path.exists():
        return {"error": "目录不存在"}

    files = []
    try:

        for file_path in abs_path.rglob("*"):
            if file_path.is_file():
                stat = file_path.stat()
                files.append(
                    {
                        "name": file_path.name,
                        "type": "file",
                        "path": str(file_path),
                        "size": stat.st_size,
                        "mtime": stat.st_mtime,
                    }
                )

    except Exception as e:
        print(f"[ERROR] 遍历文件失败: {e}")
        return {"error": str(e)}

    files.sort(key=lambda x: x.get("mtime", 0), reverse=True)
    print(f"[DEBUG] 找到 {len(files)} 个文件")
    return {"files": files}


@app.websocket("/ws/{thread_id}")
async def websocket_endpoint(websocket: WebSocket, thread_id: str):
    """
    WebSocket 实时通讯核心接口 (Real-time Communication)。

    目标：
    1. 建立长连接，实现服务端与前端的双向通信。
    2. 绑定 `thread_id`，实现会话级消息隔离。
    3. 维持心跳 (Keep-Alive)，防止连接超时。

    执行步骤：
    1. 握手：接受 WebSocket 连接请求。
    2. 注册：将连接实例绑定到 `monitor.manager`，关联 `thread_id`。
    3. 循环：进入消息监听循环，处理前端发送的心跳或指令。
    4. 异常：捕获断开连接异常，清理资源。

    Args:
        websocket (WebSocket): WebSocket 连接实例。
        thread_id (str): 当前会话的唯一标识。
    """

    try:
        validate_thread_id(thread_id)
    except HTTPException:
        await websocket.close(code=1008)
        return
    await manager.connect(websocket, thread_id)
    # 确认连接已登记，前端随后才提交问题，避免丢失早期事件。
    await websocket.send_json(
        {"type": "ready", "thread_id": thread_id, "running": thread_id in running_tasks}
    )

    try:

        while True:

            data = await websocket.receive_text()

            await websocket.send_json(
                {"type": "pong", "message": f"服务端已收到: {data}"}
            )

    except WebSocketDisconnect:

        manager.disconnect(websocket, thread_id)
        print(f"[WebSocket] 客户端已断开: {thread_id}")

    except Exception as e:

        print(f"[WebSocket] 连接异常: {e}")
        manager.disconnect(websocket, thread_id)


if __name__ == "__main__":
    uvicorn.run("api.server:app", host="0.0.0.0", port=8000, reload=True)
