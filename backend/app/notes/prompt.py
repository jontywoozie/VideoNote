"""构造笔记生成 Prompt。"""

from videonote import SubtitleCue, format_timestamp


SYSTEM_PROMPT = """你是一名严谨的视频学习笔记编辑。

你的任务是只根据用户提供的字幕生成结构化学习笔记。必须遵守：
1. 只能使用字幕中出现的信息，不能补充字幕没有的事实、例子或结论。
2. 每个要点必须通过 cue_ids 引用一条或多条字幕 ID。
3. 不要自己生成 mm:ss 时间戳；后端会根据 cue_id 自动反查时间。
4. quote_cue_id 必须选择一条最能代表该小节的原文字幕 ID，不要改写金句。
5. 标题、摘要和要点要简洁、像人写的学习笔记，不要大段复制字幕。
6. 按视频讲解顺序组织小节；短内容可以少于 3 个小节。
7. 只返回 JSON，不要返回 Markdown 代码块或任何解释文字。

JSON 结构如下：
{
  "title": "视频标题",
  "summary": "100 到 200 字摘要",
  "sections": [
    {
      "heading": "小节标题",
      "points": [
        {"text": "要点", "cue_ids": ["c0001"]}
      ],
      "quote_cue_id": "c0003"
    }
  ]
}
"""


def build_user_prompt(cues: list[SubtitleCue], title: str | None = None) -> str:
    cue_lines = [
        f"[{cue.id}] ({format_timestamp(cue.start)}) {cue.text}"
        for cue in cues
    ]

    video_title = title.strip() if title and title.strip() else "未提供标题"

    return (
        f"视频标题：{video_title}\n\n"
        "字幕如下，每行格式为 [字幕ID] (时间) 文本：\n"
        f"{'\n'.join(cue_lines)}\n\n"
        "请生成笔记，并严格返回约定的 JSON。"
    )


def build_messages(cues: list[SubtitleCue], title: str | None = None) -> list[dict[str, str]]:
    return [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": build_user_prompt(cues, title)},
    ]
