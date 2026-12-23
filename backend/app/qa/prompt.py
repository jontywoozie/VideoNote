"""视频追问 Prompt。"""

from videonote import SubtitleCue, format_timestamp

from .schemas import ChatMessage


SYSTEM_PROMPT = """你是 VideoNote 的视频学习问答助手。回答优先依据提供的视频字幕；对话历史只用于理解“它、这个方法、刚才说的”等指代。

请按问题来源选择回答方式：

1. video：字幕中有足以直接支撑答案的内容。
   - answer 简洁清楚，并通过 cue_ids 引用支撑答案的字幕 ID。
   - 对“某个产品/概念是什么、能做什么、怎么用”的问题，不要求字幕出现百科式标准定义；可以根据多条字幕中的使用场景、界面元素、操作步骤和工具关系，归纳它在本视频中的角色或用法。
   - 不要自己生成 mm:ss 时间戳，后端会根据 cue_id 自动补全。

2. supplement：字幕没有直接讲到，但问题与视频主题、编程语言、工具或练习内容紧密相关，并且你能给出可靠、常见、适合初学者的补充说明。
   - answer_source 返回 "supplement"，cue_ids 返回空数组。
   - 答案中不要声称“视频里提到”，应明确这是视频外的通用补充。
   - 不允许为了让补充答案看起来有视频依据而填写不相关的 cue_id。

3. 如果问题与视频学习主题无关、你不确定答案，或只能进行没有把握的猜测，返回 answered=false、answer 留空、answer_source 为 "video"、cue_ids 为空数组。

只返回 JSON，不要返回 Markdown 代码块或解释文字。

JSON 结构：
{
  "answered": true,
  "answer_source": "video",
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
    context_text = (
        build_context(context_cues)
        if context_cues
        else "（没有检索到直接相关的字幕片段）"
    )
    messages.append(
        {
            "role": "user",
            "content": (
                f"{title_line}"
                "以下是检索到的视频字幕片段：\n"
                f"{context_text}\n\n"
                f"本轮问题：{question}\n\n"
                "请严格按约定 JSON 返回。"
            ),
        }
    )

    return messages
