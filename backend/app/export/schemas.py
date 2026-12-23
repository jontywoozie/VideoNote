"""Markdown 导出请求模型。

导出是无状态操作：扩展把当前内存中的生成结果传回后端，
后端不保存视频、笔记或问答记录。
"""

from urllib.parse import urlparse

from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.qa.schemas import QAEvidence
from app.quiz.schemas import QuizResult
from app.notes.schemas import NoteResult


class QAExportItem(BaseModel):
    question: str
    answer: str
    answered: bool = True
    source: Literal["video", "supplement"] = "video"
    evidence: list[QAEvidence] = Field(default_factory=list)


class ExportMarkdownRequest(BaseModel):
    title: str | None = None
    video_url: str | None = None
    note: NoteResult | None = None
    quiz: QuizResult | None = None
    qa: list[QAExportItem] = Field(default_factory=list)

    @field_validator("video_url")
    @classmethod
    def validate_video_url(cls, value: str | None) -> str | None:
        if value is None:
            return None

        url = value.strip()
        if not url:
            return None

        parsed = urlparse(url)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("video_url 必须是有效的 http 或 https 地址。")

        return url
