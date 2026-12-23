import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.llm import LLMNotConfiguredError
from app.main import app
from app.notes.schemas import (
    EvidenceRef,
    NotePointOut,
    NoteResult,
    NoteSectionOut,
)

client = TestClient(app)


def make_note_result() -> NoteResult:
    evidence = EvidenceRef(cue_id="c0001", start=0.0, timestamp="00:00")
    point = NotePointOut(
        text="第一个要点",
        start=0.0,
        timestamp="00:00",
        evidence=[evidence],
    )
    section = NoteSectionOut(
        heading="第一小节",
        start=0.0,
        timestamp="00:00",
        quote="原文金句",
        quote_cue_id="c0001",
        points=[point],
    )
    return NoteResult(title="测试笔记", summary="摘要", sections=[section])


class NoteApiTest(unittest.TestCase):
    def test_generate_note_success(self):
        payload = {
            "title": "测试视频",
            "raw": {
                "body": [
                    {"from": 0, "to": 2, "content": "第一句话"},
                ]
            },
        }

        with patch("app.main.generate_note", return_value=make_note_result()):
            response = client.post("/api/notes/generate", json=payload)

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["title"], "测试笔记")
        self.assertEqual(data["sections"][0]["timestamp"], "00:00")
        self.assertEqual(
            data["sections"][0]["points"][0]["evidence"][0]["cue_id"],
            "c0001",
        )

    def test_generate_note_invalid_subtitle_returns_400(self):
        payload = {
            "raw": {
                "body": [
                    {"from": 5, "to": 2, "content": "时间错误"},
                ]
            }
        }

        response = client.post("/api/notes/generate", json=payload)

        self.assertEqual(response.status_code, 400)

    def test_generate_note_without_llm_key_returns_503(self):
        payload = {
            "raw": {
                "body": [
                    {"from": 0, "to": 2, "content": "第一句话"},
                ]
            }
        }

        with patch(
            "app.main.generate_note",
            side_effect=LLMNotConfiguredError("未配置 Key"),
        ):
            response = client.post("/api/notes/generate", json=payload)

        self.assertEqual(response.status_code, 503)
        self.assertIn("Key", response.json()["detail"])


if __name__ == "__main__":
    unittest.main()
