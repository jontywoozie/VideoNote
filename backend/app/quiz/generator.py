"""自测题生成、结构校验和时间证据补全。"""

from __future__ import annotations

from collections.abc import Callable

from pydantic import ValidationError

from app.config import settings
from app.evidence import build_evidence, valid_sorted_cue_ids
from app.json_utils import ModelJSONError, extract_json_object
from app.llm import create_llm_client
from videonote import SubtitleCue, format_timestamp

from .prompt import build_messages
from .schemas import (
    LLMQuiz,
    QuizOptionOut,
    QuizQuestionOut,
    QuizResult,
)


OPTION_KEYS = ("A", "B", "C", "D")
MAX_QUESTIONS = 5


class QuizGenerationError(RuntimeError):
    """题目无法解析或没有合法可作答题目时抛出。"""


def parse_quiz_json(content: str) -> LLMQuiz:
    try:
        data = extract_json_object(content)
    except ModelJSONError as exc:
        raise QuizGenerationError(str(exc)) from exc

    try:
        return LLMQuiz.model_validate(data)
    except ValidationError as exc:
        raise QuizGenerationError(f"模型 JSON 结构不符合约定：{exc}") from exc


def _normalize_options(raw_options: list) -> list[str] | None:
    texts = [" ".join(option.text.split()).strip() for option in raw_options]

    if len(texts) != len(OPTION_KEYS):
        return None
    if any(not text for text in texts):
        return None

    unique_texts = {text.casefold() for text in texts}
    if len(unique_texts) != len(texts):
        return None

    return texts


def build_quiz_result(raw_quiz: LLMQuiz, cues: list[SubtitleCue]) -> QuizResult:
    cue_map = {cue.id: cue for cue in cues}
    questions: list[QuizQuestionOut] = []

    for item in raw_quiz.questions:
        question_text = " ".join(item.question.split()).strip()
        option_texts = _normalize_options(item.options)
        answer_key = item.answer_key.strip().upper()
        cue_ids = valid_sorted_cue_ids(item.cue_ids, cue_map)

        if not question_text or option_texts is None:
            continue
        if answer_key not in OPTION_KEYS:
            continue
        if not cue_ids:
            continue

        first_cue = cue_map[cue_ids[0]]
        explanation = " ".join(item.explanation.split()).strip()
        if not explanation:
            explanation = "请结合引用的视频片段回顾对应内容。"

        question_id = f"q{len(questions) + 1:04d}"
        questions.append(
            QuizQuestionOut(
                id=question_id,
                question=question_text,
                options=[
                    QuizOptionOut(key=key, text=text)
                    for key, text in zip(OPTION_KEYS, option_texts, strict=True)
                ],
                answer_key=answer_key,
                explanation=explanation,
                start=first_cue.start,
                timestamp=format_timestamp(first_cue.start),
                evidence=build_evidence(cue_ids, cue_map),
            )
        )

    if not questions:
        raise QuizGenerationError("模型没有返回任何带有效证据且可作答的题目")

    questions.sort(key=lambda question: question.start)
    return QuizResult(questions=questions[:MAX_QUESTIONS])


def request_quiz_completion(messages: list[dict[str, str]]) -> str:
    client = create_llm_client()

    completion = client.chat.completions.create(
        model=settings.deepseek_model,
        messages=messages,
        temperature=0.3,
        response_format={"type": "json_object"},
        stream=False,
    )

    return completion.choices[0].message.content or ""


def generate_quiz(
    cues: list[SubtitleCue],
    title: str | None = None,
    completion_func: Callable[[list[dict[str, str]]], str] | None = None,
) -> QuizResult:
    if not cues:
        raise QuizGenerationError("字幕为空，无法生成题目")

    messages = build_messages(cues, title)
    completion = completion_func or request_quiz_completion
    content = completion(messages)

    raw_quiz = parse_quiz_json(content)
    return build_quiz_result(raw_quiz, cues)
