"""视频问答生成、证据校验和拒答控制。"""

from __future__ import annotations

from collections.abc import Callable
from typing import Literal

from pydantic import BaseModel, ValidationError

from app.config import settings
from app.evidence import valid_sorted_cue_ids
from app.json_utils import ModelJSONError, extract_json_object
from app.llm import (
    create_llm_client,
    has_request_llm_overrides,
    resolve_llm_model,
)
from videonote import SubtitleCue, format_timestamp

from .dify_client import run_qa_workflow
from .prompt import build_messages
from .retrieval import select_qa_context
from .schemas import ChatMessage, QAEvidence, QAResult


NOT_MENTIONED_ANSWER = "视频里没有提到相关内容。"


class QAGenerationError(RuntimeError):
    """问答模型返回无法解析时抛出。"""


QAContextGenerator = Callable[
    [list[SubtitleCue], str, list[ChatMessage], str | None],
    str,
]


class QALLMResult(BaseModel):
    answered: bool
    answer_source: Literal["video", "supplement"] = "video"
    answer: str = ""
    cue_ids: list[str] = []


def abstain_result() -> QAResult:
    return QAResult(
        answered=False,
        answer=NOT_MENTIONED_ANSWER,
        source="none",
        evidence=[],
    )


def parse_qa_json(content: str) -> QALLMResult:
    try:
        data = extract_json_object(content)
    except ModelJSONError as exc:
        raise QAGenerationError(str(exc)) from exc

    try:
        return QALLMResult.model_validate(data)
    except ValidationError as exc:
        raise QAGenerationError(f"问答 JSON 结构不符合约定：{exc}") from exc


def build_qa_evidence(cue_ids: list[str], cue_map: dict[str, SubtitleCue]) -> list[QAEvidence]:
    return [
        QAEvidence(
            cue_id=cue_id,
            start=cue_map[cue_id].start,
            timestamp=format_timestamp(cue_map[cue_id].start),
            text=cue_map[cue_id].text,
        )
        for cue_id in cue_ids
    ]


def request_qa_completion(messages: list[dict[str, str]]) -> str:
    client = create_llm_client()

    completion = client.chat.completions.create(
        model=resolve_llm_model(),
        messages=messages,
        temperature=0.1,
        response_format={"type": "json_object"},
        stream=False,
    )

    return completion.choices[0].message.content or ""


def request_generation(
    context_cues: list[SubtitleCue],
    question: str,
    history: list[ChatMessage],
    title: str | None = None,
) -> str:
    """按请求级配置和服务端配置选择模型提供方。

    扩展通过 X-LLM-* 请求头传入使用者自己的模型 Key 时，说明本次请求要使用
    BYOK 直连模型；此时不使用服务端配置的 Dify Workflow，避免把用户问题发到
    服务端的另一套模型编排中。
    """
    if (
        not has_request_llm_overrides()
        and settings.effective_qa_provider == "dify"
    ):
        return run_qa_workflow(context_cues, question, history, title)

    messages = build_messages(context_cues, question, history, title)
    return request_qa_completion(messages)


def answer_question(
    cues: list[SubtitleCue],
    question: str,
    history: list[ChatMessage] | None = None,
    completion_func: Callable[[list[dict[str, str]]], str] | None = None,
    generation_func: QAContextGenerator | None = None,
    title: str | None = None,
    top_k: int = 8,
) -> QAResult:
    if not cues:
        raise QAGenerationError("字幕为空，无法回答问题")

    question = question.strip()
    if not question:
        raise QAGenerationError("问题不能为空")

    history = history or []
    cue_map = {cue.id: cue for cue in cues}

    # 追问中常有“它/刚才那个”等指代。词项检索时带上最近的用户问题，
    # 让“第二个方法”这类省略表达能召回上一轮提到的内容。
    previous_user_questions = [
        message.content for message in history if message.role == "user"
    ][-2:]
    retrieval_query = " ".join([question, *previous_user_questions])

    # 短视频直接使用全量字幕；长视频才走词项检索和相邻上下文扩展。
    # 即使长视频没有词面命中，也允许模型在“视频外补充”模式下回答相关编程常识。
    context_cues = select_qa_context(
        cues,
        retrieval_query,
        top_k=top_k,
    )

    if completion_func is not None:
        # 保留消息级注入点，方便不依赖 Dify 的单元测试。
        messages = build_messages(context_cues, question, history, title)
        raw_model_output = completion_func(messages)
    else:
        generate = generation_func or request_generation
        raw_model_output = generate(context_cues, question, history, title)

    raw_result = parse_qa_json(raw_model_output)

    answer_text = raw_result.answer.strip()
    valid_ids = valid_sorted_cue_ids(raw_result.cue_ids, cue_map)

    if not raw_result.answered or not answer_text:
        return abstain_result()

    # 有真实字幕引用时按视频内答案返回；引用由后端校验，模型不能伪造时间。
    if valid_ids:
        return QAResult(
            answered=True,
            answer=answer_text,
            source="video",
            evidence=build_qa_evidence(valid_ids, cue_map),
        )

    # 没有有效引用时，只接受模型明确标记的视频外补充答案。
    # 标记为 video 却没有合法 cue_ids，仍视为不可追溯并拒答。
    if raw_result.answer_source == "supplement":
        return QAResult(
            answered=True,
            answer=answer_text,
            source="supplement",
            evidence=[],
        )

    return abstain_result()
