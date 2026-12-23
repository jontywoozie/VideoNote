"""应用配置。

所有密钥只从环境变量或本地 .env 文件读取，不写进代码。
"""

from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    deepseek_api_key: str = ""
    deepseek_base_url: str = "https://api.deepseek.com"
    deepseek_model: str = "deepseek-flash"

    # 视频问答的生成编排提供方。Dify 只负责 Workflow/Prompt/模型调用，
    # 字幕检索、证据 ID 校验和拒答仍由本服务控制。
    qa_provider: Literal["deepseek", "dify"] = "dify"
    dify_base_url: str = "https://api.dify.ai"
    dify_api_key: str = ""
    dify_qa_timeout_seconds: float = 90.0
    dify_user: str = "videonote-local"

    @property
    def llm_enabled(self) -> bool:
        return bool(self.deepseek_api_key.strip())

    @property
    def dify_enabled(self) -> bool:
        return bool(self.dify_api_key.strip())


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
