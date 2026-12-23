"""API 请求和响应模型。"""

from typing import Any

from pydantic import BaseModel, Field


class ParseSubtitleRequest(BaseModel):
    """字幕解析请求。

    raw 既可以是 B 站 BCC JSON 字符串，也可以是已经解析成对象的 JSON。
    """

    raw: str | dict[str, Any] = Field(
        ...,
        description="B 站字幕 JSON 文本或 JSON 对象",
    )


class CueOut(BaseModel):
    id: str
    start: float
    end: float
    text: str
    timestamp: str = Field(..., description="mm:ss 形式的开始时间")
    hms: str = Field(..., description="H:MM:SS 形式的开始时间")


class ParseSubtitleResponse(BaseModel):
    count: int
    duration: float = Field(..., description="最后一条字幕的结束时间，单位秒")
    cues: list[CueOut]
