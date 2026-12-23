"""把笔记、自测题和问答记录渲染为 Markdown。"""

from __future__ import annotations

import re
from datetime import datetime

from app.qa.schemas import QAEvidence
from app.quiz.schemas import QuizQuestionOut

from .schemas import ExportMarkdownRequest


INVALID_FILENAME_CHARS = re.compile(r'[\\/:*?"<>|\x00-\x1f]+')
WHITESPACE_RE = re.compile(r"\s+")


def inline_text(text: str) -> str:
    """把模型文本压成适合 Markdown 列表项的单行文本。"""
    return WHITESPACE_RE.sub(" ", text or "").strip()


def primary_evidence_timestamp(evidence: list[QAEvidence] | None) -> str:
    """只保留一组证据中最早的时间戳，避免导出内容被多个时间戳打断。"""
    for item in evidence or []:
        timestamp = getattr(item, "timestamp", "")
        if timestamp:
            return f"`{timestamp}`"
    return ""


def render_note(data: ExportMarkdownRequest) -> list[str]:
    note = data.note
    if note is None:
        return []

    lines = ["## 结构化笔记", ""]

    if note.summary:
        lines.extend([f"> {inline_text(note.summary)}", ""])

    for section in note.sections:
        heading = inline_text(section.heading) or "未命名小节"
        lines.append(f"### {heading} `{section.timestamp}`")
        lines.append("")

        if section.quote:
            lines.extend([f"> {inline_text(section.quote)}", ""])

        for point in section.points:
            text = inline_text(point.text)
            line = f"- {text}"
            evidence = primary_evidence_timestamp(point.evidence)
            if evidence:
                line += f"  \n  时间：{evidence}"
            lines.append(line)

        lines.append("")

    return lines


def render_quiz_question(index: int, question: QuizQuestionOut) -> list[str]:
    title = inline_text(question.question)
    lines = [
        f"{index}. **{title}** `{question.timestamp}`",
        "",
    ]

    for option in question.options:
        lines.append(f"   - **{option.key}.** {inline_text(option.text)}")

    lines.append("")
    lines.append(f"   - 正确答案：**{question.answer_key}**")

    if question.explanation:
        lines.append(f"   - 解析：{inline_text(question.explanation)}")

    evidence = primary_evidence_timestamp(question.evidence)
    if evidence:
        lines.append(f"   - 时间：{evidence}")

    lines.append("")
    return lines


def render_quiz(data: ExportMarkdownRequest) -> list[str]:
    quiz = data.quiz
    if quiz is None or not quiz.questions:
        return []

    lines = ["## 自测题", ""]
    for index, question in enumerate(quiz.questions, start=1):
        lines.extend(render_quiz_question(index, question))
    return lines


def render_qa(data: ExportMarkdownRequest) -> list[str]:
    if not data.qa:
        return []

    lines = ["## 问答记录", ""]

    for item in data.qa:
        question = inline_text(item.question)
        answer = inline_text(item.answer)
        answer_label = (
            "**答（视频外补充）：**"
            if item.source == "supplement"
            else "**答：**"
        )
        lines.extend(
            [
                f"### 问：{question}",
                "",
                f"{answer_label} {answer}",
                "",
            ]
        )

        evidence = primary_evidence_timestamp(item.evidence)
        if evidence:
            lines.extend([f"时间：{evidence}", ""])

    return lines


def has_export_content(data: ExportMarkdownRequest) -> bool:
    if data.note is not None:
        note = data.note
        if note.title or note.summary or note.sections:
            return True

    if data.quiz is not None and data.quiz.questions:
        return True

    if data.qa:
        return True

    return False


def render_export_markdown(
    data: ExportMarkdownRequest,
    generated_at: datetime | None = None,
) -> str:
    generated_at = generated_at or datetime.now()
    title = (
        data.title
        or (data.note.title if data.note and data.note.title else None)
        or "VideoNote 学习记录"
    )

    lines = [
        f"# {inline_text(title)}",
        "",
    ]

    if data.video_url:
        lines.extend(
            [
                f"**视频链接：** <{data.video_url}>",
                "",
            ]
        )

    lines.extend(
        [
            f"> 由 VideoNote 导出，生成时间：{generated_at.strftime('%Y-%m-%d %H:%M')}",
            "",
        ]
    )

    for renderer in (render_note, render_quiz, render_qa):
        section = renderer(data)
        if section:
            lines.extend(section)

    # Markdown 文件末尾保留一个换行。
    return "\n".join(lines).rstrip() + "\n"


def build_export_filename(
    title: str | None,
    generated_at: datetime | None = None,
) -> str:
    generated_at = generated_at or datetime.now()
    timestamp = generated_at.strftime("%Y%m%d-%H%M%S")

    safe_title = ""
    if title:
        safe_title = INVALID_FILENAME_CHARS.sub("_", title)
        safe_title = WHITESPACE_RE.sub(" ", safe_title).strip(" ._")
        safe_title = safe_title[:50].strip(" ._")

    if safe_title:
        return f"videonote-{safe_title}-{timestamp}.md"
    return f"videonote-{timestamp}.md"
