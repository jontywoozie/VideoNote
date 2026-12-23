import json
import unittest

from app.qa import answer_question
from app.qa.retrieval import LexicalRetriever, tokenize
from app.qa.schemas import ChatMessage
from videonote import SubtitleCue


def make_cues() -> list[SubtitleCue]:
    return [
        SubtitleCue(id="c0001", start=0.0, end=3.0, text="今天讲一个学习方法。"),
        SubtitleCue(id="c0002", start=3.0, end=8.0, text="这个方法分为两个步骤。"),
        SubtitleCue(id="c0003", start=8.0, end=14.0, text="第一步是建立知识索引。"),
    ]


class QAGeneratorTest(unittest.TestCase):
    def test_tokenize_chinese_bigrams(self):
        tokens = tokenize("考试范围")
        self.assertEqual(tokens, ["考试", "试范", "范围"])

    def test_retriever_finds_matching_cue(self):
        retriever = LexicalRetriever(make_cues())
        hits = retriever.search("方法分为几个步骤")

        self.assertTrue(hits)
        self.assertEqual(hits[0].cue_id, "c0002")

    def test_answer_with_valid_evidence(self):
        def fake_completion(_messages):
            return json.dumps(
                {
                    "answered": True,
                    "answer": "分为两个步骤。",
                    "cue_ids": ["c0002", "bad-id"],
                },
                ensure_ascii=False,
            )

        result = answer_question(
            make_cues(),
            "这个方法分为几步？",
            completion_func=fake_completion,
        )

        self.assertTrue(result.answered)
        self.assertEqual(result.answer, "分为两个步骤。")
        self.assertEqual(len(result.evidence), 1)
        evidence = result.evidence[0]
        self.assertEqual(evidence.cue_id, "c0002")
        self.assertEqual(evidence.timestamp, "00:03")
        self.assertIn("两个步骤", evidence.text)

    def test_no_lexical_match_abstains_without_model(self):
        def forbidden_completion(_messages):
            raise AssertionError("没有检索结果时不应调用模型")

        result = answer_question(
            make_cues(),
            "火星上有哪些城市？",
            completion_func=forbidden_completion,
        )

        self.assertFalse(result.answered)
        self.assertEqual(result.answer, "视频里没有提到相关内容。")
        self.assertEqual(result.evidence, [])

    def test_model_says_not_mentioned(self):
        def fake_completion(_messages):
            return json.dumps(
                {"answered": False, "answer": "", "cue_ids": []},
                ensure_ascii=False,
            )

        result = answer_question(
            make_cues(),
            "考试范围是什么？",
            completion_func=fake_completion,
        )

        self.assertFalse(result.answered)
        self.assertEqual(result.answer, "视频里没有提到相关内容。")

    def test_answer_without_valid_citation_is_rejected(self):
        def fake_completion(_messages):
            return json.dumps(
                {
                    "answered": True,
                    "answer": "模型编造的答案",
                    "cue_ids": ["missing"],
                },
                ensure_ascii=False,
            )

        result = answer_question(
            make_cues(),
            "方法分为几步？",
            completion_func=fake_completion,
        )

        self.assertFalse(result.answered)
        self.assertEqual(result.answer, "视频里没有提到相关内容。")

    def test_history_is_passed_for_follow_up_question(self):
        captured_messages = []

        def fake_completion(messages):
            captured_messages.extend(messages)
            return json.dumps(
                {
                    "answered": True,
                    "answer": "第一步是建立索引。",
                    "cue_ids": ["c0003"],
                },
                ensure_ascii=False,
            )

        history = [
            ChatMessage(role="user", content="这个方法的第一步是什么？"),
            ChatMessage(role="assistant", content="需要结合字幕说明。"),
        ]

        result = answer_question(
            make_cues(),
            "那第二步呢？",
            history=history,
            completion_func=fake_completion,
        )

        self.assertTrue(result.answered)
        self.assertEqual(result.evidence[0].cue_id, "c0003")
        self.assertTrue(
            any(message["role"] == "user" and "第一步" in message["content"]
                for message in captured_messages)
        )


if __name__ == "__main__":
    unittest.main()
