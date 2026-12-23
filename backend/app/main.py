"""VideoNote 后端入口。

提供字幕解析、笔记生成、自测题生成和模型状态接口。
"""

from fastapi import FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from openai import APIError
from urllib.parse import quote

from videonote import (
    SubtitleCue,
    SubtitleParseError,
    format_hms,
    format_timestamp,
    parse_bilibili_subtitle,
)

from .config import settings
from .export import (
    ExportMarkdownRequest,
    build_export_filename,
    render_export_markdown,
)
from .export.markdown import has_export_content
from .llm import LLMNotConfiguredError
from .notes import GenerateNoteRequest, NoteResult, generate_note
from .notes.generator import NoteGenerationError
from .qa import (
    DifyNotConfiguredError,
    DifyQAError,
    QAGenerationError,
    QARequest,
    QAResult,
    answer_question,
)
from .quiz import QuizGenerationError, QuizResult, generate_quiz
from .schemas import CueOut, ParseSubtitleRequest, ParseSubtitleResponse

app = FastAPI(
    title="VideoNote API",
    version="0.1.0",
    description="长视频字幕解析、笔记生成、自测题与视频内追问后端。",
)

# M1 是本地开发版本，先允许浏览器扩展和本地页面直接访问。
# 公开部署时需要把 allow_origins 收敛为明确的前端/扩展来源。
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/llm/status")
def llm_status() -> dict[str, object]:
    """只返回模型配置状态，不返回 API Key。"""
    return {
        "provider": "deepseek",
        "enabled": settings.llm_enabled,
        "base_url": settings.deepseek_base_url,
        "model": settings.deepseek_model,
        "qa_provider": settings.qa_provider,
        "qa_provider_effective": settings.effective_qa_provider,
        "dify_enabled": settings.dify_enabled,
        "dify_base_url": settings.dify_base_url,
    }


def parse_cues_or_400(raw: str | dict) -> list[SubtitleCue]:
    try:
        cues = parse_bilibili_subtitle(raw)
    except SubtitleParseError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if not cues:
        raise HTTPException(status_code=400, detail="字幕为空，无法生成内容")

    return cues


@app.post("/api/subtitles/parse", response_model=ParseSubtitleResponse)
def parse_subtitle(payload: ParseSubtitleRequest) -> ParseSubtitleResponse:
    try:
        cues = parse_bilibili_subtitle(payload.raw)
    except SubtitleParseError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    cue_outputs = [
        CueOut(
            id=cue.id,
            start=cue.start,
            end=cue.end,
            text=cue.text,
            timestamp=format_timestamp(cue.start),
            hms=format_hms(cue.start),
        )
        for cue in cues
    ]

    return ParseSubtitleResponse(
        count=len(cue_outputs),
        duration=cues[-1].end if cues else 0.0,
        cues=cue_outputs,
    )


@app.post("/api/notes/generate", response_model=NoteResult)
def generate_video_note(payload: GenerateNoteRequest) -> NoteResult:
    cues = parse_cues_or_400(payload.raw)

    try:
        return generate_note(cues, title=payload.title)
    except LLMNotConfiguredError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except NoteGenerationError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except APIError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"模型服务调用失败：{type(exc).__name__}",
        ) from exc


@app.post("/api/quiz/generate", response_model=QuizResult)
def generate_video_quiz(payload: GenerateNoteRequest) -> QuizResult:
    cues = parse_cues_or_400(payload.raw)

    try:
        return generate_quiz(cues, title=payload.title)
    except LLMNotConfiguredError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except QuizGenerationError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except APIError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"模型服务调用失败：{type(exc).__name__}",
        ) from exc


@app.post("/api/qa/ask", response_model=QAResult)
def ask_video_question(payload: QARequest) -> QAResult:
    cues = parse_cues_or_400(payload.raw)

    try:
        return answer_question(
            cues,
            question=payload.question,
            history=payload.history,
            title=payload.title,
        )
    except (LLMNotConfiguredError, DifyNotConfiguredError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except (QAGenerationError, DifyQAError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except APIError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"模型服务调用失败：{type(exc).__name__}",
        ) from exc


@app.post("/api/export/markdown")
def export_markdown(payload: ExportMarkdownRequest) -> Response:
    if not has_export_content(payload):
        raise HTTPException(
            status_code=400,
            detail="没有可导出的笔记、题目或问答内容。",
        )

    markdown = render_export_markdown(payload)
    filename = build_export_filename(payload.title)
    encoded_filename = quote(filename)

    return Response(
        content=markdown,
        media_type="text/markdown; charset=utf-8",
        headers={
            "Content-Disposition": (
                "attachment; filename=\"videonote-export.md\"; "
                f"filename*=UTF-8''{encoded_filename}"
            )
        },
    )
