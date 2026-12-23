import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.config import settings
from app.main import app

FIXTURE_PATH = Path(__file__).parent / "fixtures" / "sample_bilibili.json"

client = TestClient(app)


class SubtitleApiTest(unittest.TestCase):
    def test_health(self):
        response = client.get("/api/health")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})

    def test_llm_status(self):
        with (
            patch.object(settings, "qa_provider", "auto"),
            patch.object(settings, "dify_api_key", ""),
        ):
            response = client.get("/api/llm/status")

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["provider"], "deepseek")
        self.assertEqual(data["qa_provider"], "auto")
        self.assertEqual(data["qa_provider_effective"], "deepseek")
        self.assertIn("enabled", data)
        self.assertTrue(data["model"])
        self.assertNotIn("api_key", data)

    def test_parse_subtitle_from_json_string(self):
        raw = FIXTURE_PATH.read_text(encoding="utf-8")

        response = client.post("/api/subtitles/parse", json={"raw": raw})

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["count"], 3)
        self.assertEqual(data["duration"], 8.25)

        first = data["cues"][0]
        self.assertEqual(first["id"], "c0001")
        self.assertEqual(first["text"], "大家好 欢迎来到这门课")
        self.assertEqual(first["timestamp"], "00:00")
        self.assertEqual(first["hms"], "00:00")

        second = data["cues"][1]
        self.assertEqual(second["timestamp"], "00:02")

    def test_parse_subtitle_from_object(self):
        response = client.post(
            "/api/subtitles/parse",
            json={
                "raw": {
                    "body": [
                        {"from": 0, "to": 1, "content": "直接传对象"},
                    ]
                }
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["cues"][0]["text"], "直接传对象")

    def test_invalid_subtitle_returns_400(self):
        response = client.post(
            "/api/subtitles/parse",
            json={"raw": {"body": [{"from": 5, "to": 2, "content": "时间错误"}]}},
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("结束时间", response.json()["detail"])

    def test_missing_raw_field_returns_422(self):
        response = client.post("/api/subtitles/parse", json={})

        self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main()
