import json
import unittest

from app.notes.generator import (
    NoteGenerationError,
    generate_note,
    parse_model_json,
)
from videonote import SubtitleCue


def make_cues() -> list[SubtitleCue]:
    return [
        SubtitleCue(id="c0001", start=0.0, end=3.0, text="大家好，今天讲第一个方法。"),
        SubtitleCue(id="c0002", start=3.0, end=7.0, text="这个方法分为两步。"),
        SubtitleCue(id="c0003", start=7.0, end=12.0, text="第一步是建立索引。"),
    ]


class NoteGeneratorTest(unittest.TestCase):
    def test_generate_note_derives_time_and_exact_quote(self):
        def fake_completion(_messages):
            return json.dumps(
                {
                    "title": "学习方法课",
                    "summary": "视频介绍了一个两步方法。",
                    "sections": [
                        {
                            "heading": "方法步骤",
                            "points": [
                                {
                                    "text": "方法分为两步。",
                                    "cue_ids": ["c0002", "invalid-id"],
                                },
                                {
                                    "text": "第一步是建立索引。",
                                    "cue_ids": ["c0003"],
                                },
                            ],
                            "quote_cue_id": "c0001",
                        }
                    ],
                },
                ensure_ascii=False,
            )

        result = generate_note(make_cues(), title="备用标题", completion_func=fake_completion)

        self.assertEqual(result.title, "学习方法课")
        self.assertEqual(len(result.sections), 1)

        section = result.sections[0]
        self.assertEqual(section.heading, "方法步骤")
        self.assertEqual(section.timestamp, "00:03")
        self.assertEqual(section.quote_cue_id, "c0001")
        self.assertEqual(section.quote, "大家好，今天讲第一个方法。")

        first_point = section.points[0]
        self.assertEqual(first_point.timestamp, "00:03")
        self.assertEqual([item.cue_id for item in first_point.evidence], ["c0002"])

    def test_parse_json_from_markdown_fence(self):
        content = """```json
        {"title": "标题", "summary": "摘要", "sections": []}
        ```"""

        parsed = parse_model_json(content)
        self.assertEqual(parsed.title, "标题")

    def test_invalid_quote_falls_back_to_point_evidence(self):
        def fake_completion(_messages):
            return json.dumps(
                {
                    "title": "标题",
                    "summary": "摘要",
                    "sections": [
                        {
                            "heading": "小节",
                            "points": [
                                {"text": "有效要点", "cue_ids": ["c0003"]},
                            ],
                            "quote_cue_id": "missing",
                        }
                    ],
                },
                ensure_ascii=False,
            )

        result = generate_note(make_cues(), completion_func=fake_completion)

        self.assertEqual(result.sections[0].quote_cue_id, "c0003")
        self.assertEqual(result.sections[0].quote, "第一步是建立索引。")

    def test_section_without_valid_evidence_is_rejected(self):
        def fake_completion(_messages):
            return json.dumps(
                {
                    "title": "标题",
                    "summary": "摘要",
                    "sections": [
                        {
                            "heading": "无效小节",
                            "points": [
                                {"text": "没有有效引用", "cue_ids": ["bad"]},
                            ],
                            "quote_cue_id": "also-bad",
                        }
                    ],
                },
                ensure_ascii=False,
            )

        with self.assertRaisesRegex(NoteGenerationError, "有效字幕证据"):
            generate_note(make_cues(), completion_func=fake_completion)

    def test_empty_model_output_raises(self):
        with self.assertRaisesRegex(NoteGenerationError, "模型返回为空"):
            generate_note(make_cues(), completion_func=lambda _messages: "")


if __name__ == "__main__":
    unittest.main()
