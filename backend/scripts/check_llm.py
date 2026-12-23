"""本地模型连通性检查：python -m scripts.check_llm"""

from app.config import settings
from app.llm import LLMNotConfiguredError, ping_llm


def main() -> int:
    print(f"base_url: {settings.deepseek_base_url}")
    print(f"model: {settings.deepseek_model}")
    print(f"api_key: {'已配置' if settings.llm_enabled else '未配置'}")

    if not settings.llm_enabled:
        print("请先复制 .env.example 为 .env，并填写 DEEPSEEK_API_KEY。")
        return 1

    try:
        answer = ping_llm()
    except LLMNotConfiguredError as exc:
        print(f"配置错误：{exc}")
        return 1
    except Exception as exc:  # 连通脚本需要把网络、鉴权、模型错误直接展示给开发者
        print(f"模型调用失败：{type(exc).__name__}: {exc}")
        return 2

    print(f"模型返回：{answer}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
