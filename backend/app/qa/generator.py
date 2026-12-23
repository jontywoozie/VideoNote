"""视频问答生成、证据校验和拒答控制。"""

from __future__ import annotations

from collections.abc import Callable

from pydantic import BaseModel, ValidationError

from app.config import settings
from app.evidence import valid_sorted_cue_ids
from app.json_utils import ModelJSONError, extract_json_object
from app.llm import create_llm_client
from videonote import SubtitleCue, format_timestamp

from .dify_client import run_qa_workflow
from .prompt import build_messages
from .retrieval import LexicalRetriever, expand_with_neighbors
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
    answer: str = ""
    cue_ids: list[str] = []


def abstain_result() -> QAResult:
    return QAResult(answered=False, answer=NOT_MENTIONED_ANSWER, evidence=[])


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
        model=settings.deepseek_model,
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
    """按配置选择 Dify Workflow 或直接调用 DeepSeek。"""
    if settings.qa_provider == "dify":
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
    ordered_ids = [cue.id for cue in cues]

    # 追问中常有“它/刚才那个”等指代。词项检索时带上最近的用户问题，
    # 让“第二个方法”这类省略表达能召回上一轮提到的内容。
    previous_user_questions = [
        message.content for message in history if message.role == "user"
    ][-2:]
    retrieval_query = " ".join([question, *previous_user_questions])

    retriever = LexicalRetriever(cues)
    hits = retriever.search(retrieval_query, top_k=top_k)

    if not hits:
        return abstain_result()

    hit_ids = [hit.cue_id for hit in hits]
    context_ids = expand_with_neighbors(hit_ids, ordered_ids, radius=1)
    context_cues = [cue_map[cue_id] for cue_id in context_ids]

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

    # 模型即使声称 answered=true，只要没有答案文本或真实引用，也统一拒答，
    # 避免返回无法追溯、可能来自模型常识的内容。
    if not raw_result.answered or not answer_text or not valid_ids:
        return abstain_result()

    return QAResult(
        answered=True,
        answer=answer_text,
        evidence=build_qa_evidence(valid_ids, cue_map),
    )
