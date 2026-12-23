"""应用配置。

所有密钥只从环境变量或本地 .env 文件读取，不写进代码。
"""

from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


QAProviderSetting = Literal["auto", "deepseek", "dify"]
EffectiveQAProvider = Literal["deepseek", "dify"]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    deepseek_api_key: str = ""
    deepseek_base_url: str = "https://api.deepseek.com"
    deepseek_model: str = "deepseek-flash"

    # 视频问答生成提供方：
    # - auto：配置了 DIFY_API_KEY 时使用 Dify，否则使用后端内置 Prompt 直连模型；
    # - deepseek：始终由 FastAPI 直接调用 OpenAI 兼容模型；
    # - dify：始终调用 Dify Workflow，缺少 Key 时给出明确配置错误。
    # 无论使用哪种提供方，字幕检索、证据 ID 校验和拒答都由本服务控制。
    qa_provider: QAProviderSetting = "auto"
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

    @property
    def effective_qa_provider(self) -> EffectiveQAProvider:
        if self.qa_provider == "dify":
            return "dify"
        if self.qa_provider == "deepseek":
            return "deepseek"
        return "dify" if self.dify_enabled else "deepseek"


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
