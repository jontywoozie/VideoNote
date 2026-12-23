"""基于本地字幕文件进行单轮追问。

用法：
python -m scripts.ask samples/short.json "这个方法分为几步？"
"""

import argparse
from pathlib import Path

from app.llm import LLMNotConfiguredError
from app.qa import QAGenerationError, answer_question
from videonote import SubtitleParseError, load_bilibili_subtitle


def main() -> int:
    parser = argparse.ArgumentParser(description="针对字幕内容提问")
    parser.add_argument("subtitle_path", type=Path)
    parser.add_argument("question", type=str)
    args = parser.parse_args()

    try:
        cues = load_bilibili_subtitle(args.subtitle_path)
        result = answer_question(cues, args.question)
    except (SubtitleParseError, QAGenerationError, LLMNotConfiguredError) as exc:
        print(f"问答失败：{exc}")
        return 1
    except Exception as exc:
        print(f"模型调用失败：{type(exc).__name__}: {exc}")
        return 2

    print(result.model_dump_json(indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
