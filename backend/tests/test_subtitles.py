import unittest
from pathlib import Path

from videonote import (
    SubtitleParseError,
    format_hms,
    format_timestamp,
    load_bilibili_subtitle,
    parse_bilibili_subtitle,
)

FIXTURE_PATH = Path(__file__).parent / "fixtures" / "sample_bilibili.json"


class SubtitleParserTest(unittest.TestCase):
    def test_load_and_normalize_fixture(self):
        cues = load_bilibili_subtitle(FIXTURE_PATH)

        self.assertEqual(len(cues), 3)
        self.assertEqual([cue.id for cue in cues], ["c0001", "c0002", "c0003"])
        self.assertEqual(cues[0].text, "大家好 欢迎来到这门课")
        self.assertEqual(cues[0].start, 0.0)
        self.assertEqual(cues[0].end, 2.5)
        self.assertEqual(cues[1].text, "今天讲第一个方法")
        self.assertEqual(cues[2].start, 6.0)

    def test_parse_dict_input(self):
        cues = parse_bilibili_subtitle(
            {
                "body": [
                    {"from": 1, "to": 2, "content": "第一句"},
                    {"from": 2, "to": 3, "content": "第二句"},
                ]
            }
        )

        self.assertEqual([cue.text for cue in cues], ["第一句", "第二句"])
        self.assertEqual(cues[1].id, "c0002")

    def test_format_timestamp(self):
        self.assertEqual(format_timestamp(0), "00:00")
        self.assertEqual(format_timestamp(12.9), "00:12")
        self.assertEqual(format_timestamp(738.2), "12:18")
        # 超过 1 小时时，mm 继续累计为总分钟数。
        self.assertEqual(format_timestamp(3725), "62:05")

    def test_format_hms(self):
        self.assertEqual(format_hms(738.2), "12:18")
        self.assertEqual(format_hms(3725), "1:02:05")

    def test_invalid_json(self):
        with self.assertRaisesRegex(SubtitleParseError, "不是合法 JSON"):
            parse_bilibili_subtitle("{not-json")

    def test_missing_body(self):
        with self.assertRaisesRegex(SubtitleParseError, "缺少 body"):
            parse_bilibili_subtitle({})

    def test_end_before_start(self):
        with self.assertRaisesRegex(SubtitleParseError, "结束时间"):
            parse_bilibili_subtitle(
                {"body": [{"from": 5, "to": 2, "content": "时间异常"}]}
            )

    def test_invalid_time_type(self):
        with self.assertRaisesRegex(SubtitleParseError, "from 必须是数字"):
            parse_bilibili_subtitle(
                {"body": [{"from": "five", "to": 6, "content": "时间类型错误"}]}
            )


if __name__ == "__main__":
    unittest.main()
