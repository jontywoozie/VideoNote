"""用本地字幕文件真实调用模型生成笔记。

用法：
python -m scripts.generate_note tests/fixtures/sample_bilibili.json --title 示例视频
"""

import argparse
from pathlib import Path

from app.llm import LLMNotConfiguredError
from app.notes import NoteGenerationError, generate_note
from videonote import SubtitleParseError, load_bilibili_subtitle


def main() -> int:
    parser = argparse.ArgumentParser(description="从 B 站字幕 JSON 生成 VideoNote 笔记")
    parser.add_argument("subtitle_path", type=Path, help="B 站 BCC 字幕 JSON 文件路径")
    parser.add_argument("--title", default=None, help="视频标题（可选）")
    args = parser.parse_args()

    try:
        cues = load_bilibili_subtitle(args.subtitle_path)
        result = generate_note(cues, title=args.title)
    except (SubtitleParseError, NoteGenerationError, LLMNotConfiguredError) as exc:
        print(f"生成失败：{exc}")
        return 1
    except Exception as exc:
        print(f"模型调用失败：{type(exc).__name__}: {exc}")
        return 2

    print(result.model_dump_json(indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
