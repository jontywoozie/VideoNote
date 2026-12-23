import json
import unittest

from app.quiz import QuizGenerationError, generate_quiz
from videonote import SubtitleCue


def make_cues() -> list[SubtitleCue]:
    return [
        SubtitleCue(id="c0001", start=0.0, end=3.0, text="今天讲一个学习方法。"),
        SubtitleCue(id="c0002", start=3.0, end=8.0, text="这个方法分为两个步骤。"),
        SubtitleCue(id="c0003", start=8.0, end=14.0, text="第一步是建立知识索引。"),
    ]


def quiz_completion(_messages):
    return json.dumps(
        {
            "questions": [
                {
                    "question": "这个方法分为几个步骤？",
                    "options": [
                        {"key": "A", "text": "一个"},
                        {"key": "B", "text": "两个"},
                        {"key": "C", "text": "三个"},
                        {"key": "D", "text": "四个"},
                    ],
                    "answer_key": "B",
                    "explanation": "视频明确说分为两个步骤。",
                    "cue_ids": ["c0002", "bad-id"],
                }
            ]
        },
        ensure_ascii=False,
    )


class QuizGeneratorTest(unittest.TestCase):
    def test_generate_valid_quiz(self):
        result = generate_quiz(make_cues(), completion_func=quiz_completion)

        self.assertEqual(len(result.questions), 1)
        question = result.questions[0]

        self.assertEqual(question.id, "q0001")
        self.assertEqual([option.key for option in question.options], ["A", "B", "C", "D"])
        self.assertEqual(question.answer_key, "B")
        self.assertEqual(question.timestamp, "00:03")
        self.assertEqual([item.cue_id for item in question.evidence], ["c0002"])
        self.assertIn("两个步骤", question.explanation)

    def test_invalid_answer_is_filtered(self):
        def completion(_messages):
            return json.dumps(
                {
                    "questions": [
                        {
                            "question": "答案非法的题",
                            "options": [
                                {"text": "A"},
                                {"text": "B"},
                                {"text": "C"},
                                {"text": "D"},
                            ],
                            "answer_key": "E",
                            "explanation": "",
                            "cue_ids": ["c0001"],
                        }
                    ]
                }
            )

        with self.assertRaisesRegex(QuizGenerationError, "可作答"):
            generate_quiz(make_cues(), completion_func=completion)

    def test_duplicate_options_are_filtered(self):
        def completion(_messages):
            return json.dumps(
                {
                    "questions": [
                        {
                            "question": "选项重复",
                            "options": [
                                {"text": "相同"},
                                {"text": "相同"},
                                {"text": "C"},
                                {"text": "D"},
                            ],
                            "answer_key": "A",
                            "explanation": "解析",
                            "cue_ids": ["c0001"],
                        }
                    ]
                }
            )

        with self.assertRaises(QuizGenerationError):
            generate_quiz(make_cues(), completion_func=completion)

    def test_question_without_evidence_is_filtered(self):
        def completion(_messages):
            return json.dumps(
                {
                    "questions": [
                        {
                            "question": "没有证据",
                            "options": [
                                {"text": "A"},
                                {"text": "B"},
                                {"text": "C"},
                                {"text": "D"},
                            ],
                            "answer_key": "A",
                            "explanation": "解析",
                            "cue_ids": ["missing"],
                        }
                    ]
                }
            )

        with self.assertRaises(QuizGenerationError):
            generate_quiz(make_cues(), completion_func=completion)


if __name__ == "__main__":
    unittest.main()
