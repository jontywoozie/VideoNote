import json
import unittest
from unittest.mock import Mock, patch

from app.config import settings
from app.qa.dify_client import (
    DifyNotConfiguredError,
    DifyQAError,
    build_workflow_run_url,
    extract_workflow_json,
    run_qa_workflow,
)
from app.qa.generator import answer_question
from app.qa.schemas import ChatMessage
from videonote import SubtitleCue


def make_cues() -> list[SubtitleCue]:
    return [
        SubtitleCue(id="c0001", start=0.0, end=3.0, text="这个方法分为两个步骤。"),
        SubtitleCue(id="c0002", start=3.0, end=8.0, text="第一步是建立知识索引。"),
    ]


class DifyClientTest(unittest.TestCase):
    def test_workflow_url_accepts_root_and_v1_base(self):
        self.assertEqual(
            build_workflow_run_url("http://localhost"),
            "http://localhost/v1/workflows/run",
        )
        self.assertEqual(
            build_workflow_run_url("http://localhost/"),
            "http://localhost/v1/workflows/run",
        )
        self.assertEqual(
            build_workflow_run_url("http://localhost/v1"),
            "http://localhost/v1/workflows/run",
        )
        self.assertEqual(
            build_workflow_run_url("http://localhost/v1/"),
            "http://localhost/v1/workflows/run",
        )

    def test_extract_recommended_qa_json_output(self):
        payload = {
            "data": {
                "status": "succeeded",
                "outputs": {
                    "qa_json": json.dumps(
                        {
                            "answered": True,
                            "answer": "两个步骤。",
                            "cue_ids": ["c0001"],
                        },
                        ensure_ascii=False,
                    )
                },
            }
        }

        text = extract_workflow_json(payload)
        self.assertIn("两个步骤", text)

    def test_extract_failed_workflow_raises(self):
        payload = {
            "data": {
                "status": "failed",
                "error": "LLM node failed",
                "outputs": {},
            }
        }

        with self.assertRaises(DifyQAError):
            extract_workflow_json(payload)

    def test_missing_api_key_raises_configuration_error(self):
        with patch.object(settings, "dify_api_key", ""):
            with self.assertRaises(DifyNotConfiguredError):
                run_qa_workflow(make_cues(), "问题？", [])

    def test_run_workflow_sends_inputs_and_bearer_token(self):
        response = Mock()
        response.status_code = 200
        response.json.return_value = {
            "data": {
                "status": "succeeded",
                "outputs": {
                    "qa_json": json.dumps(
                        {
                            "answered": True,
                            "answer": "两个步骤。",
                            "cue_ids": ["c0001"],
                        },
                        ensure_ascii=False,
                    )
                },
            }
        }

        client = Mock()
        client.post.return_value = response
        client_cm = Mock()
        client_cm.__enter__ = Mock(return_value=client)
        client_cm.__exit__ = Mock(return_value=False)

        with (
            patch.object(settings, "dify_api_key", "test-dify-key"),
            patch.object(settings, "dify_base_url", "https://dify.example.com/"),
            patch("app.qa.dify_client.httpx.Client", return_value=client_cm),
        ):
            output = run_qa_workflow(
                make_cues(),
                "分为几步？",
                [ChatMessage(role="user", content="上一轮问题")],
                title="测试视频",
            )

        self.assertIn("两个步骤", output)

        args, kwargs = client.post.call_args
        self.assertEqual(args[0], "https://dify.example.com/v1/workflows/run")
        self.assertEqual(
            kwargs["headers"]["Authorization"],
            "Bearer test-dify-key",
        )
        self.assertEqual(kwargs["json"]["response_mode"], "blocking")
        self.assertEqual(kwargs["json"]["user"], settings.dify_user)

        inputs = kwargs["json"]["inputs"]
        self.assertEqual(inputs["title"], "测试视频")
        self.assertEqual(inputs["question"], "分为几步？")
        self.assertIn("[c0001]", inputs["context"])
        self.assertIn("上一轮问题", inputs["history"])

    def test_http_error_raises_dify_error(self):
        response = Mock()
        response.status_code = 401
        response.json.return_value = {"message": "invalid api key"}

        client = Mock()
        client.post.return_value = response
        client_cm = Mock()
        client_cm.__enter__ = Mock(return_value=client)
        client_cm.__exit__ = Mock(return_value=False)

        with (
            patch.object(settings, "dify_api_key", "bad-key"),
            patch("app.qa.dify_client.httpx.Client", return_value=client_cm),
        ):
            with self.assertRaisesRegex(DifyQAError, "invalid api key"):
                run_qa_workflow(make_cues(), "问题？", [])


class QADifyGenerationTest(unittest.TestCase):
    def test_generation_func_receives_retrieved_context_title_and_history(self):
        captured = {}

        def fake_generation(context_cues, question, history, title):
            captured["context_ids"] = [cue.id for cue in context_cues]
            captured["question"] = question
            captured["history"] = history
            captured["title"] = title
            return json.dumps(
                {
                    "answered": True,
                    "answer": "两个步骤。",
                    "cue_ids": ["c0001"],
                },
                ensure_ascii=False,
            )

        history = [ChatMessage(role="user", content="之前的问题")]
        result = answer_question(
            make_cues(),
            "方法分为几步？",
            history=history,
            title="测试视频",
            generation_func=fake_generation,
        )

        self.assertTrue(result.answered)
        self.assertEqual(result.evidence[0].cue_id, "c0001")
        self.assertEqual(captured["title"], "测试视频")
        self.assertEqual(captured["question"], "方法分为几步？")
        self.assertEqual(captured["history"], history)
        self.assertIn("c0001", captured["context_ids"])


if __name__ == "__main__":
    unittest.main()
