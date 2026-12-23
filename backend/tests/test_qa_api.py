import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app
from app.qa.schemas import QAEvidence, QAResult

client = TestClient(app)


class QAApiTest(unittest.TestCase):
    def test_ask_success(self):
        payload = {
            "raw": {
                "body": [
                    {"from": 0, "to": 3, "content": "这个方法分为两个步骤。"},
                ]
            },
            "question": "分为几步？",
            "history": [],
        }
        result = QAResult(
            answered=True,
            answer="两个步骤。",
            evidence=[
                QAEvidence(
                    cue_id="c0001",
                    start=0.0,
                    timestamp="00:00",
                    text="这个方法分为两个步骤。",
                )
            ],
        )

        with patch("app.main.answer_question", return_value=result):
            response = client.post("/api/qa/ask", json=payload)

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertTrue(data["answered"])
        self.assertEqual(data["source"], "video")
        self.assertEqual(data["evidence"][0]["cue_id"], "c0001")

    def test_ask_empty_question_returns_422(self):
        response = client.post(
            "/api/qa/ask",
            json={
                "raw": {"body": [{"from": 0, "to": 1, "content": "内容"}]},
                "question": "",
            },
        )

        self.assertEqual(response.status_code, 422)

    def test_ask_invalid_subtitle_returns_400(self):
        response = client.post(
            "/api/qa/ask",
            json={
                "raw": {"body": [{"from": 2, "to": 1, "content": "错误"}]},
                "question": "问题",
            },
        )

        self.assertEqual(response.status_code, 400)


if __name__ == "__main__":
    unittest.main()
