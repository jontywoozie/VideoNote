"""DeepSeek / OpenAI 兼容模型客户端。

M1.2.1 只验证配置和连通性；后续笔记生成、追问和题目生成都复用这里的客户端。
"""

from openai import OpenAI

from .config import settings


class LLMNotConfiguredError(RuntimeError):
    """没有配置模型 API Key 时抛出。"""


def create_llm_client() -> OpenAI:
    if not settings.llm_enabled:
        raise LLMNotConfiguredError(
            "未配置 DEEPSEEK_API_KEY，请在 backend/.env 中填写后重试。"
        )

    return OpenAI(
        api_key=settings.deepseek_api_key.strip(),
        base_url=settings.deepseek_base_url,
        timeout=60.0,
    )


def ping_llm() -> str:
    """发送一次最小请求，验证 base_url、模型名和 Key 是否可用。"""
    client = create_llm_client()

    completion = client.chat.completions.create(
        model=settings.deepseek_model,
        messages=[
            {"role": "user", "content": "只回复两个字：正常"},
        ],
        stream=False,
    )

    return completion.choices[0].message.content or ""
