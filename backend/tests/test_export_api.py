import unittest
from datetime import datetime

from fastapi.testclient import TestClient

from app.export import build_export_filename, render_export_markdown
from app.export.schemas import ExportMarkdownRequest, QAExportItem
from app.main import app
from app.notes.schemas import NotePointOut, NoteResult, NoteSectionOut
from app.qa.schemas import QAEvidence
from app.quiz.schemas import QuizOptionOut, QuizQuestionOut, QuizResult
from app.evidence import EvidenceRef

client = TestClient(app)


def make_payload() -> dict:
    evidence = EvidenceRef(cue_id="c0001", start=0.0, timestamp="00:00")
    later_evidence = EvidenceRef(
        cue_id="c0003",
        start=9.0,
        timestamp="00:09",
    )
    qa_evidence = QAEvidence(
        cue_id="c0002",
        start=3.0,
        timestamp="00:03",
        text="第一步是建立索引。",
    )

    note = NoteResult(
        title="示例笔记",
        summary="本视频介绍一个两步方法。",
        sections=[
            NoteSectionOut(
                heading="方法概览",
                start=0.0,
                timestamp="00:00",
                quote="这个方法分为两个步骤。",
                quote_cue_id="c0001",
                points=[
                    NotePointOut(
                        text="方法分为两步。",
                        start=0.0,
                        timestamp="00:00",
                        evidence=[evidence, later_evidence],
                    )
                ],
            )
        ],
    )

    quiz = QuizResult(
        questions=[
            QuizQuestionOut(
                id="q0001",
                question="方法分为几步？",
                options=[
                    QuizOptionOut(key="A", text="一步"),
                    QuizOptionOut(key="B", text="两步"),
                ],
                answer_key="B",
                explanation="视频明确说分为两个步骤。",
                start=0.0,
                timestamp="00:00",
                evidence=[evidence],
            )
        ]
    )

    return {
        "title": "示例视频",
        "video_url": "https://www.bilibili.com/video/BV1234567890?p=1",
        "note": note.model_dump(),
        "quiz": quiz.model_dump(),
        "qa": [
            QAExportItem(
                question="第一步是什么？",
                answer="建立知识索引。",
                evidence=[qa_evidence],
            ).model_dump()
        ],
    }


class MarkdownRenderTest(unittest.TestCase):
    def test_render_contains_all_sections(self):
        data = ExportMarkdownRequest.model_validate(make_payload())
        markdown = render_export_markdown(
            data,
            generated_at=datetime(2026, 12, 23, 18, 30),
        )

        self.assertIn("# 示例视频", markdown)
        self.assertIn(
            "**视频链接：** <https://www.bilibili.com/video/BV1234567890?p=1>",
            markdown,
        )
        self.assertIn("## 结构化笔记", markdown)
        self.assertIn("### 方法概览 `00:00`", markdown)
        self.assertIn("> 这个方法分为两个步骤。", markdown)
        self.assertIn("方法分为两步。", markdown)
        self.assertIn("时间：`00:00`", markdown)
        self.assertNotIn("00:09", markdown)
        self.assertIn("## 自测题", markdown)
        self.assertIn("**B.** 两步", markdown)
        self.assertIn("正确答案：**B**", markdown)
        self.assertIn("## 问答记录", markdown)
        self.assertIn("### 问：第一步是什么？", markdown)
        self.assertIn("建立知识索引。", markdown)
        self.assertIn("`00:03`", markdown)
        self.assertIn("2026-12-23 18:30", markdown)

    def test_filename_sanitizes_invalid_characters(self):
        filename = build_export_filename(
            'a/b:c*d?视频',
            generated_at=datetime(2026, 12, 23, 18, 30, 45),
        )

        self.assertTrue(filename.startswith("videonote-a_b_c_d_视频-"))
        self.assertTrue(filename.endswith("20261223-183045.md"))
        self.assertNotIn("/", filename)
        self.assertNotIn("?", filename)

    def test_supplement_qa_is_labeled_without_timestamp(self):
        payload = make_payload()
        payload["qa"][0]["source"] = "supplement"
        payload["qa"][0]["evidence"] = []

        data = ExportMarkdownRequest.model_validate(payload)
        markdown = render_export_markdown(data)

        self.assertIn("**答（视频外补充）：**", markdown)
        self.assertNotIn("时间：`00:03`", markdown)


class ExportApiTest(unittest.TestCase):
    def test_export_markdown_success(self):
        response = client.post("/api/export/markdown", json=make_payload())

        self.assertEqual(response.status_code, 200)
        self.assertIn("text/markdown", response.headers["content-type"])
        disposition = response.headers["content-disposition"]
        self.assertIn("attachment", disposition)
        self.assertIn("filename*=UTF-8''", disposition)

        content = response.text
        self.assertIn("# 示例视频", content)
        self.assertIn("https://www.bilibili.com/video/BV1234567890", content)
        self.assertIn("## 自测题", content)
        self.assertIn("## 问答记录", content)

    def test_export_empty_content_returns_400(self):
        response = client.post(
            "/api/export/markdown",
            json={"title": "空内容", "note": None, "quiz": None, "qa": []},
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("没有可导出", response.json()["detail"])

    def test_invalid_video_url_returns_422(self):
        payload = make_payload()
        payload["video_url"] = "javascript:alert(1)"

        response = client.post("/api/export/markdown", json=payload)

        self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main()
