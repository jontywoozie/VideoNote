"""自测题生成 Prompt。"""

from videonote import SubtitleCue, format_timestamp


SYSTEM_PROMPT = """你是一名严谨的课程出题老师。

请只根据用户提供的视频字幕生成单选题，用于学习者检查自己是否理解视频内容。必须遵守：
1. 题目和正确答案必须能由字幕直接支持，不能出字幕以外的超纲题。
2. 每道题恰好 4 个选项，且只有 1 个正确答案；干扰项要合理，但不能有两个正确答案。
3. 解析要简短，并说明依据来自视频中的哪个内容。
4. 每道题必须通过 cue_ids 引用字幕 ID。
5. 不要自己生成时间戳，后端会根据 cue_id 自动反查。
6. 题目数量通常为 3 到 5 道；字幕内容很少时可以减少，不要为了凑数编造。
7. 只返回 JSON，不要返回 Markdown 代码块或解释文字。

JSON 结构如下：
{
  "questions": [
    {
      "question": "题干",
      "options": [
        {"key": "A", "text": "选项 A"},
        {"key": "B", "text": "选项 B"},
        {"key": "C", "text": "选项 C"},
        {"key": "D", "text": "选项 D"}
      ],
      "answer_key": "A",
      "explanation": "答案解析",
      "cue_ids": ["c0001"]
    }
  ]
}
"""


def build_messages(cues: list[SubtitleCue], title: str | None = None) -> list[dict[str, str]]:
    cue_lines = [
        f"[{cue.id}] ({format_timestamp(cue.start)}) {cue.text}"
        for cue in cues
    ]
    video_title = title.strip() if title and title.strip() else "未提供标题"

    user_prompt = (
        f"视频标题：{video_title}\n\n"
        "字幕如下：\n"
        f"{'\n'.join(cue_lines)}\n\n"
        "请生成可由上述内容回答的单选题，并严格返回约定 JSON。"
    )

    return [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": user_prompt},
    ]
