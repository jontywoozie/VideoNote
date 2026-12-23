"""Dify Workflow 问答客户端。

Dify 只负责 Prompt 编排和模型调用。本模块返回 Workflow 生成的 JSON 文本，
cue_ids 是否真实、答案是否可追溯，仍由 generator 统一校验。
"""

from __future__ import annotations

import json
from typing import Any

import httpx

from app.config import settings
from videonote import SubtitleCue

from .prompt import build_context, build_history_text
from .schemas import ChatMessage


class DifyQAError(RuntimeError):
    """Dify Workflow 调用或返回结构异常。"""


class DifyNotConfiguredError(DifyQAError):
    """QA_PROVIDER=dify 但缺少 Dify API Key。"""


OUTPUT_KEYS = ("qa_json", "result", "answer", "output", "text")


def build_workflow_run_url(base_url: str) -> str:
    """兼容 Dify 根地址和 API 基础地址。

    允许配置成 ``http://localhost`` 或 ``http://localhost/v1``；
    两种形式最终都指向 ``/v1/workflows/run``。
    """
    base = base_url.rstrip("/")
    if base.endswith("/v1"):
        return f"{base}/workflows/run"
    return f"{base}/v1/workflows/run"


def _error_message_from_body(body: Any) -> str:
    if isinstance(body, dict):
        for key in ("message", "error", "detail"):
            value = body.get(key)
            if isinstance(value, str) and value.strip():
                return value

        data = body.get("data")
        if isinstance(data, dict):
            error = data.get("error")
            if isinstance(error, str) and error.strip():
                return error

    return "Dify 返回了无法识别的错误响应"


def extract_workflow_json(body: dict[str, Any]) -> str:
    """从 blocking Workflow 响应中取出模型生成的 JSON 字符串。

    推荐在 Dify End/Output 节点把输出变量命名为 qa_json。这里同时兼容
    result/answer/text 等常见命名，降低手动配置时的命名负担。
    """
    data = body.get("data")
    if not isinstance(data, dict):
        raise DifyQAError("Dify 响应缺少 data 对象")

    if data.get("status") == "failed":
        error = data.get("error") or data.get("message") or "Workflow 执行失败"
        raise DifyQAError(str(error))

    outputs = data.get("outputs")
    if not isinstance(outputs, dict):
        raise DifyQAError("Dify 响应缺少 data.outputs 对象")

    for key in OUTPUT_KEYS:
        value = outputs.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
        if isinstance(value, dict) and "answered" in value:
            return json.dumps(value, ensure_ascii=False)

    for value in outputs.values():
        if isinstance(value, str) and '"answered"' in value:
            return value.strip()

    raise DifyQAError(
        "Dify Workflow 未返回问答 JSON。请在结束节点配置 qa_json 输出变量，"
        "并将 LLM 节点生成的 JSON 文本映射到该变量。"
    )


def run_qa_workflow(
    context_cues: list[SubtitleCue],
    question: str,
    history: list[ChatMessage],
    title: str | None = None,
) -> str:
    """调用 Dify Workflow blocking API，返回模型输出文本。"""
    if not settings.dify_enabled:
        raise DifyNotConfiguredError(
            "当前问答提供方为 Dify，但 backend/.env 未配置 DIFY_API_KEY。"
        )

    url = build_workflow_run_url(settings.dify_base_url)
    context_text = (
        build_context(context_cues)
        if context_cues
        else "（没有检索到直接相关的字幕片段）"
    )
    payload = {
        "inputs": {
            "title": title or "",
            "question": question,
            "context": context_text,
            "history": build_history_text(history),
        },
        "response_mode": "blocking",
        "user": settings.dify_user or "videonote-local",
    }
    headers = {
        "Authorization": f"Bearer {settings.dify_api_key}",
        "Content-Type": "application/json",
    }

    try:
        with httpx.Client(timeout=settings.dify_qa_timeout_seconds) as client:
            response = client.post(url, json=payload, headers=headers)
    except httpx.HTTPError as exc:
        raise DifyQAError(f"无法连接 Dify Workflow：{type(exc).__name__}") from exc

    if response.status_code >= 400:
        try:
            body = response.json()
        except ValueError:
            body = response.text
        detail = _error_message_from_body(body) if not isinstance(body, str) else body[:300]
        raise DifyQAError(
            f"Dify Workflow 调用失败（HTTP {response.status_code}）：{detail}"
        )

    try:
        body = response.json()
    except ValueError as exc:
        raise DifyQAError("Dify 返回的不是合法 JSON") from exc

    return extract_workflow_json(body)
