"""DeepSeek / OpenAI 兼容模型客户端。

模型配置有两个来源：

1. backend/.env 中的服务端默认配置；
2. 扩展在单次请求中通过 X-LLM-* 请求头传入的使用者自带配置。

请求级配置只存在于当前请求的 ContextVar 中，不写数据库、不写配置文件。
"""

from contextvars import ContextVar, Token
from dataclasses import dataclass

from openai import APIError, OpenAI

from .config import settings


class LLMNotConfiguredError(RuntimeError):
    """没有配置模型 API Key 时抛出。"""


@dataclass(frozen=True)
class LLMRequestOverrides:
    """单次 HTTP 请求携带的模型连接覆盖项。"""

    api_key: str | None = None
    base_url: str | None = None
    model: str | None = None

    def has_any_value(self) -> bool:
        return any(
            isinstance(value, str) and value.strip()
            for value in (self.api_key, self.base_url, self.model)
        )


_current_request_overrides: ContextVar[LLMRequestOverrides | None] = ContextVar(
    "llm_request_overrides",
    default=None,
)


def set_request_llm_overrides(
    overrides: LLMRequestOverrides | None,
) -> Token[LLMRequestOverrides | None]:
    return _current_request_overrides.set(overrides)


def reset_request_llm_overrides(
    token: Token[LLMRequestOverrides | None],
) -> None:
    _current_request_overrides.reset(token)


def get_request_llm_overrides() -> LLMRequestOverrides | None:
    return _current_request_overrides.get()


def has_request_llm_overrides() -> bool:
    overrides = _current_request_overrides.get()
    return overrides is not None and overrides.has_any_value()


def _clean(value: str | None) -> str:
    return value.strip() if isinstance(value, str) else ""


def normalize_llm_base_url(value: str | None) -> str:
    """归一化 OpenAI SDK 使用的 API 根地址。

    使用者有时会复制完整的 chat/completions 请求地址；OpenAI SDK 会自行拼接
    ``/chat/completions``，因此这里去掉末尾的接口路径，避免最终路径重复。
    """
    base_url = _clean(value).rstrip("/")
    if base_url.endswith("/chat/completions"):
        base_url = base_url[: -len("/chat/completions")].rstrip("/")
    return base_url


def resolve_llm_api_key() -> str:
    overrides = _current_request_overrides.get()
    request_key = _clean(overrides.api_key if overrides else None)
    return request_key or settings.deepseek_api_key.strip()


def resolve_llm_base_url() -> str:
    overrides = _current_request_overrides.get()
    request_base_url = normalize_llm_base_url(
        overrides.base_url if overrides else None
    )
    return request_base_url or normalize_llm_base_url(
        settings.deepseek_base_url
    )


def resolve_llm_model() -> str:
    overrides = _current_request_overrides.get()
    request_model = _clean(overrides.model if overrides else None)
    return request_model or settings.deepseek_model.strip()


def create_llm_client() -> OpenAI:
    api_key = resolve_llm_api_key()
    if not api_key:
        raise LLMNotConfiguredError(
            "未配置模型 API Key：请点击扩展右上角“模型设置”填写自己的 Key，"
            "或在后端 .env 中配置 DEEPSEEK_API_KEY。"
        )

    return OpenAI(
        api_key=api_key,
        base_url=resolve_llm_base_url(),
        timeout=60.0,
    )


def ping_llm() -> str:
    """发送一次最小请求，验证 base_url、模型名和 Key 是否可用。"""
    client = create_llm_client()

    completion = client.chat.completions.create(
        model=resolve_llm_model(),
        messages=[
            {"role": "user", "content": "只回复两个字：正常"},
        ],
        stream=False,
    )

    return completion.choices[0].message.content or ""


def _is_json_mode_unsupported(error: APIError) -> bool:
    if getattr(error, "status_code", None) != 400:
        return False

    message = str(error).lower()
    return "response_format" in message or "json_object" in message


def create_json_chat_completion(
    messages: list[dict[str, str]],
    *,
    temperature: float,
):
    """请求 JSON 输出；服务不支持 response_format 时降级为普通对话请求。

    Prompt 已明确要求只返回 JSON，且结果解析器能从 Markdown 代码块中提取对象，
    因此少数 OpenAI 兼容服务缺少 JSON mode 时仍可尝试生成。
    """
    client = create_llm_client()
    request_kwargs = {
        "model": resolve_llm_model(),
        "messages": messages,
        "temperature": temperature,
        "response_format": {"type": "json_object"},
        "stream": False,
    }

    try:
        return client.chat.completions.create(**request_kwargs)
    except APIError as error:
        if not _is_json_mode_unsupported(error):
            raise

        request_kwargs.pop("response_format", None)
        return client.chat.completions.create(**request_kwargs)
