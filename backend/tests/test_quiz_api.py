import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app
from app.quiz.schemas import (
    EvidenceRef,
    QuizOptionOut,
    QuizQuestionOut,
    QuizResult,
)

client = TestClient(app)


def make_quiz_result() -> QuizResult:
    evidence = EvidenceRef(cue_id="c0001", start=0.0, timestamp="00:00")
    question = QuizQuestionOut(
        id="q0001",
        question="测试题？",
        options=[
            QuizOptionOut(key="A", text="选项 A"),
            QuizOptionOut(key="B", text="选项 B"),
            QuizOptionOut(key="C", text="选项 C"),
            QuizOptionOut(key="D", text="选项 D"),
        ],
        answer_key="A",
        explanation="解析",
        start=0.0,
        timestamp="00:00",
        evidence=[evidence],
    )
    return QuizResult(questions=[question])


class QuizApiTest(unittest.TestCase):
    def test_generate_quiz_success(self):
        payload = {
            "raw": {
                "body": [
                    {"from": 0, "to": 2, "content": "第一句话"},
                ]
            }
        }

        with patch("app.main.generate_quiz", return_value=make_quiz_result()):
            response = client.post("/api/quiz/generate", json=payload)

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["questions"]), 1)
        self.assertEqual(data["questions"][0]["answer_key"], "A")
        self.assertEqual(
            data["questions"][0]["evidence"][0]["cue_id"],
            "c0001",
        )

    def test_generate_quiz_invalid_subtitle_returns_400(self):
        response = client.post(
            "/api/quiz/generate",
            json={"raw": {"body": [{"from": 3, "to": 1, "content": "错误"}]}},
        )

        self.assertEqual(response.status_code, 400)


if __name__ == "__main__":
    unittest.main()
