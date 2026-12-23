"""调用模型并把模型输出校验、补全为带真实时间证据的笔记。

关键设计：模型不直接生成时间戳，只选择 cue_id。
后端根据字幕表反查 start、timestamp 和原文，降低时间编造和金句改写风险。
"""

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
    LLMNote,
    NotePointOut,
    NoteResult,
    NoteSectionOut,
)


class NoteGenerationError(RuntimeError):
    """模型返回无法解析或没有有效证据时抛出。"""


def parse_model_json(content: str) -> LLMNote:
    """提取并校验笔记 JSON。"""
    try:
        data = extract_json_object(content)
    except ModelJSONError as exc:
        raise NoteGenerationError(str(exc)) from exc

    try:
        return LLMNote.model_validate(data)
    except ValidationError as exc:
        raise NoteGenerationError(f"模型 JSON 结构不符合约定：{exc}") from exc


def build_note_result(
    raw_note: LLMNote,
    cues: list[SubtitleCue],
    fallback_title: str | None = None,
) -> NoteResult:
    """用真实字幕数据补全时间戳和金句，并丢弃无证据的要点/小节。"""
    cue_map = {cue.id: cue for cue in cues}
    sections: list[NoteSectionOut] = []

    for section in raw_note.sections:
        points: list[NotePointOut] = []

        for point in section.points:
            text = " ".join(point.text.split()).strip()
            cue_ids = valid_sorted_cue_ids(point.cue_ids, cue_map)

            if not text or not cue_ids:
                continue

            first_cue = cue_map[cue_ids[0]]
            points.append(
                NotePointOut(
                    text=text,
                    start=first_cue.start,
                    timestamp=format_timestamp(first_cue.start),
                    evidence=build_evidence(cue_ids, cue_map),
                )
            )

        if not points:
            continue

        valid_quote_id = section.quote_cue_id if section.quote_cue_id in cue_map else None
        if valid_quote_id is None:
            # 模型给的金句 ID 无效时，使用第一个要点的首条证据，保证引用真实存在。
            valid_quote_id = points[0].evidence[0].cue_id

        quote_cue = cue_map[valid_quote_id]
        # 小节时间以要点证据为准；金句可能是相邻过渡句，不把它的时间强行作为小节起点。
        section_start = min(point.start for point in points)

        heading = " ".join(section.heading.split()).strip() or "未命名小节"

        sections.append(
            NoteSectionOut(
                heading=heading,
                start=section_start,
                timestamp=format_timestamp(section_start),
                quote=quote_cue.text,
                quote_cue_id=valid_quote_id,
                points=points,
            )
        )

    if not sections:
        raise NoteGenerationError("模型没有返回任何带有效字幕证据的小节")

    sections.sort(key=lambda item: item.start)

    title = " ".join(raw_note.title.split()).strip()
    if not title:
        title = (fallback_title or "").strip() or "未命名视频"

    summary = " ".join(raw_note.summary.split()).strip() or "模型未生成摘要。"

    return NoteResult(title=title, summary=summary, sections=sections)


def request_note_completion(messages: list[dict[str, str]]) -> str:
    """实际调用 DeepSeek/OpenAI 兼容接口。"""
    client = create_llm_client()

    completion = client.chat.completions.create(
        model=settings.deepseek_model,
        messages=messages,
        temperature=0.2,
        response_format={"type": "json_object"},
        stream=False,
    )

    return completion.choices[0].message.content or ""


def generate_note(
    cues: list[SubtitleCue],
    title: str | None = None,
    completion_func: Callable[[list[dict[str, str]]], str] | None = None,
) -> NoteResult:
    """生成并校验笔记。

    completion_func 可在测试中替换为假函数，避免真实调用模型。
    """
    if not cues:
        raise NoteGenerationError("字幕为空，无法生成笔记")

    messages = build_messages(cues, title)
    completion = completion_func or request_note_completion
    content = completion(messages)

    raw_note = parse_model_json(content)
    return build_note_result(raw_note, cues, fallback_title=title)
