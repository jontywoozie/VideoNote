"""笔记生成相关数据模型。

分成两层：

- LLM*：约束模型应该返回的 JSON 结构；模型只允许引用 cueId。
- Note*：后端校验并补全时间、原文后返回给前端的结构。
"""

from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.evidence import EvidenceRef


class LLMPoint(BaseModel):
    model_config = ConfigDict(extra="ignore")

    text: str = Field(..., description="一个简短要点")
    cue_ids: list[str] = Field(default_factory=list, description="支撑该要点的字幕 ID")


class LLMSection(BaseModel):
    model_config = ConfigDict(extra="ignore")

    heading: str = Field(..., description="小节标题")
    points: list[LLMPoint] = Field(default_factory=list)
    quote_cue_id: str | None = Field(
        default=None,
        description="原文金句对应的字幕 ID，必须来自输入字幕",
    )


class LLMNote(BaseModel):
    model_config = ConfigDict(extra="ignore")

    title: str
    summary: str
    sections: list[LLMSection] = Field(default_factory=list)


class NotePointOut(BaseModel):
    text: str
    start: float
    timestamp: str
    evidence: list[EvidenceRef]


class NoteSectionOut(BaseModel):
    heading: str
    start: float
    timestamp: str
    quote: str
    quote_cue_id: str
    points: list[NotePointOut]


class NoteResult(BaseModel):
    title: str
    summary: str
    sections: list[NoteSectionOut]


class GenerateNoteRequest(BaseModel):
    title: str | None = Field(default=None, description="视频标题，可选")
    raw: str | dict[str, Any] = Field(
        ...,
        description="B 站 BCC 字幕 JSON 文本或对象",
    )
