"""视频追问 Prompt。"""

from videonote import SubtitleCue, format_timestamp

from .schemas import ChatMessage


SYSTEM_PROMPT = """你是 VideoNote 的视频内容问答助手。

你只能依据提供的视频字幕回答问题。对话历史只用于理解“它、这个方法、刚才说的”等指代，不能作为视频之外的事实来源。

必须遵守：
1. 如果字幕证据不足以回答，answered 返回 false，answer 留空，cue_ids 返回空数组。
2. answered 为 true 时，answer 要简洁清楚，并通过 cue_ids 引用支撑回答的字幕 ID。
3. 不要自己生成 mm:ss 时间戳，后端会根据 cue_id 自动补全。
4. 不能使用字幕之外的常识、猜测或其他视频信息补全答案。
5. 只返回 JSON，不要返回 Markdown 代码块或解释文字。

JSON 结构：
{
  "answered": true,
  "answer": "答案正文",
  "cue_ids": ["c0001"]
}
"""


def build_context(cues: list[SubtitleCue]) -> str:
    return "\n".join(
        f"[{cue.id}] ({format_timestamp(cue.start)}) {cue.text}"
        for cue in cues
    )


def build_history_text(history: list[ChatMessage], limit: int = 6) -> str:
    """把最近对话整理成 Dify 输入变量使用的纯文本。"""
    role_names = {"user": "用户", "assistant": "助手"}
    lines = [
        f"{role_names[message.role]}：{message.content}"
        for message in history[-limit:]
    ]
    return "\n".join(lines)


def build_messages(
    context_cues: list[SubtitleCue],
    question: str,
    history: list[ChatMessage],
    title: str | None = None,
) -> list[dict[str, str]]:
    messages: list[dict[str, str]] = [{"role": "system", "content": SYSTEM_PROMPT}]

    # 只保留最近若干轮，避免请求无限增长。
    for message in history[-6:]:
        messages.append({"role": message.role, "content": message.content})

    title_line = f"视频标题：{title}\n" if title else ""
    messages.append(
        {
            "role": "user",
            "content": (
                f"{title_line}"
                "以下是检索到的视频字幕片段：\n"
                f"{build_context(context_cues)}\n\n"
                f"本轮问题：{question}\n\n"
                "请严格按约定 JSON 返回。"
            ),
        }
    )

    return messages
