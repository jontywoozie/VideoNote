import json
import unittest

from app.qa import answer_question
from app.qa.prompt import build_messages
from app.qa.retrieval import LexicalRetriever, select_qa_context, tokenize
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

    def test_unrelated_question_can_still_abstain(self):
        def fake_completion(_messages):
            return json.dumps(
                {"answered": False, "answer": "", "cue_ids": []},
                ensure_ascii=False,
            )

        result = answer_question(
            make_cues(),
            "火星上有哪些城市？",
            completion_func=fake_completion,
        )

        self.assertFalse(result.answered)
        self.assertEqual(result.answer, "视频里没有提到相关内容。")
        self.assertEqual(result.source, "none")
        self.assertEqual(result.evidence, [])

    def test_supplement_answer_without_citation_is_allowed(self):
        def fake_completion(_messages):
            return json.dumps(
                {
                    "answered": True,
                    "answer_source": "supplement",
                    "answer": "Python 没有 ++ 运算符，可以使用 += 1。",
                    "cue_ids": [],
                },
                ensure_ascii=False,
            )

        result = answer_question(
            make_cues(),
            "Python 的赋值运算符有 ++ 吗？",
            completion_func=fake_completion,
        )

        self.assertTrue(result.answered)
        self.assertEqual(result.source, "supplement")
        self.assertIn("++", result.answer)
        self.assertEqual(result.evidence, [])

    def test_short_video_passes_full_context(self):
        captured_messages = []

        def fake_completion(messages):
            captured_messages.extend(messages)
            return json.dumps(
                {
                    "answered": True,
                    "answer_source": "supplement",
                    "answer": "视频外补充答案。",
                    "cue_ids": [],
                },
                ensure_ascii=False,
            )

        answer_question(
            make_cues(),
            "视频没有直接提到的 Python 问题？",
            completion_func=fake_completion,
        )

        user_content = captured_messages[-1]["content"]
        self.assertIn("今天讲一个学习方法", user_content)
        self.assertIn("第一步是建立知识索引", user_content)

    def test_select_context_returns_all_short_cues(self):
        cues = make_cues()
        self.assertEqual(select_qa_context(cues, "无关问题"), cues)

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

    def test_video_answer_without_valid_citation_is_rejected(self):
        def fake_completion(_messages):
            return json.dumps(
                {
                    "answered": True,
                    "answer_source": "video",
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

    def test_definition_questions_allow_descriptive_summary_prompt(self):
        messages = build_messages(make_cues(), "slack是什么", [])

        system_prompt = messages[0]["content"]
        self.assertIn("不要求字幕出现百科式标准定义", system_prompt)
        self.assertIn("视频外的通用补充", system_prompt)
        self.assertIn('"answer_source": "video"', system_prompt)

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
