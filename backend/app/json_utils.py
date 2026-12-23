"""模型 JSON 输出解析工具。"""

import json
from typing import Any


class ModelJSONError(ValueError):
    """模型输出中没有可解析的 JSON 对象。"""


def extract_json_object(content: str) -> dict[str, Any]:
    """从模型文本中提取最外层 JSON 对象。

    兼容模型偶尔返回 ```json 代码块或在 JSON 前后添加说明文字。
    """
    if not content or not content.strip():
        raise ModelJSONError("模型返回为空")

    start = content.find("{")
    end = content.rfind("}")

    if start == -1 or end == -1 or end <= start:
        raise ModelJSONError("模型返回中没有找到 JSON 对象")

    json_text = content[start : end + 1]

    try:
        data = json.loads(json_text)
    except json.JSONDecodeError as exc:
        raise ModelJSONError(f"模型返回的 JSON 无法解析：{exc.msg}") from exc

    if not isinstance(data, dict):
        raise ModelJSONError("模型返回的 JSON 顶层必须是对象")

    return data
