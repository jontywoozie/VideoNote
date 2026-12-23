"""视频内追问的数据模型。"""

from typing import Literal

from pydantic import BaseModel, Field

from app.evidence import EvidenceRef


QASource = Literal["video", "supplement", "none"]


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class QARequest(BaseModel):
    raw: str | dict
    question: str = Field(..., min_length=1, description="用户本轮问题")
    title: str | None = None
    history: list[ChatMessage] = Field(
        default_factory=list,
        description="最近对话，不包含本轮问题；第一版由前端携带。",
    )


class QAEvidence(EvidenceRef):
    text: str


class QAResult(BaseModel):
    answered: bool
    answer: str
    source: QASource = "video"
    evidence: list[QAEvidence] = Field(default_factory=list)
