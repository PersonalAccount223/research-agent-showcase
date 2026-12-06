import os
from pathlib import Path

from dotenv import load_dotenv
from langchain.chat_models import init_chat_model

load_dotenv(Path(__file__).resolve().parents[1] / ".env")
model_name = os.getenv("LLM_MODEL")
if not model_name:
    raise ValueError("请在 .env 中配置 LLM_MODEL")

model = init_chat_model(
    model=model_name,
    model_provider="openai",
)
