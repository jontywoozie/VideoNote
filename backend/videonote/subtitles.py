"""B 站字幕解析与时间格式化。

M0 只处理 B 站字幕接口下载后的 BCC JSON 文件，格式大致如下：

{
  "body": [
    {"from": 0.0, "to": 2.5, "content": "你好"}
  ]
}

注意：这里不负责请求 B 站接口，也不保存用户 Cookie；
浏览器扩展以后拿到字幕内容后，可以直接把 JSON 文本传给本模块。
"""

from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

_WHITESPACE_RE = re.compile(r"\s+")


class SubtitleParseError(ValueError):
    """字幕内容不合法或时间轴异常时抛出。"""


@dataclass(frozen=True)
class SubtitleCue:
    """一条标准化字幕。

    id: 系统内部使用的稳定编号，例如 c0001。
    start/end: 单位均为秒。
    text: 合并换行、去除多余空白后的字幕文本。
    """

    id: str
    start: float
    end: float
    text: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "start": self.start,
            "end": self.end,
            "text": self.text,
        }


def normalize_text(text: str) -> str:
    """把字幕中的换行和连续空白合并成一个空格。"""
    return _WHITESPACE_RE.sub(" ", text).strip()


def _parse_time(value: Any, index: int, field: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise SubtitleParseError(f"第 {index} 条字幕的 {field} 必须是数字")

    seconds = float(value)
    if not math.isfinite(seconds) or seconds < 0:
        raise SubtitleParseError(f"第 {index} 条字幕的 {field} 不是合法的非负时间")

    return seconds


def parse_bilibili_subtitle(raw: str | bytes | dict[str, Any]) -> list[SubtitleCue]:
    """解析 B 站 BCC 字幕 JSON。

    参数可以是 JSON 字符串、UTF-8 字节，或已经解析好的字典。
    空白字幕会被跳过；时间格式错误时抛出 SubtitleParseError。
    """
    if isinstance(raw, dict):
        data = raw
    else:
        if isinstance(raw, bytes):
            raw = raw.decode("utf-8")

        try:
            data = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise SubtitleParseError(f"字幕不是合法 JSON：{exc.msg}") from exc

    if not isinstance(data, dict):
        raise SubtitleParseError("字幕 JSON 顶层必须是对象")

    body = data.get("body")
    if not isinstance(body, list):
        raise SubtitleParseError("字幕 JSON 缺少 body 数组")

    cues: list[SubtitleCue] = []

    for index, item in enumerate(body, start=1):
        if not isinstance(item, dict):
            raise SubtitleParseError(f"第 {index} 条字幕必须是对象")

        raw_text = item.get("content", "")
        if raw_text is None:
            raw_text = ""
        if not isinstance(raw_text, str):
            raw_text = str(raw_text)

        text = normalize_text(raw_text)
        if not text:
            # 空字幕不参与后续笔记生成，同时让有效字幕编号保持连续。
            continue

        start = _parse_time(item.get("from"), index, "from")
        end = _parse_time(item.get("to"), index, "to")

        if end < start:
            raise SubtitleParseError(
                f"第 {index} 条字幕的结束时间 {end} 早于开始时间 {start}"
            )

        cue_id = f"c{len(cues) + 1:04d}"
        cues.append(SubtitleCue(id=cue_id, start=start, end=end, text=text))

    return cues


def load_bilibili_subtitle(path: str | Path) -> list[SubtitleCue]:
    """从本地 JSON 文件读取并解析 B 站字幕。"""
    subtitle_path = Path(path)

    try:
        raw = subtitle_path.read_text(encoding="utf-8")
    except OSError as exc:
        raise SubtitleParseError(f"无法读取字幕文件：{subtitle_path}") from exc

    return parse_bilibili_subtitle(raw)


def format_timestamp(seconds: float) -> str:
    """格式化为总分钟数形式，例如 738.2 秒 -> 12:18。

    超过 1 小时也继续累加分钟，例如 3725 秒 -> 62:05，
    以贴合产品需求中的 [mm:ss] 引用形式。
    """
    if not math.isfinite(seconds) or seconds < 0:
        raise ValueError("时间戳必须是非负有限数字")

    total_seconds = math.floor(seconds)
    minutes, remain_seconds = divmod(total_seconds, 60)
    return f"{minutes:02d}:{remain_seconds:02d}"


def format_hms(seconds: float) -> str:
    """格式化为 H:MM:SS，适合长视频界面展示。"""
    if not math.isfinite(seconds) or seconds < 0:
        raise ValueError("时间戳必须是非负有限数字")

    total_seconds = math.floor(seconds)
    hours, remainder = divmod(total_seconds, 3600)
    minutes, secs = divmod(remainder, 60)

    if hours:
        return f"{hours}:{minutes:02d}:{secs:02d}"
    return f"{minutes:02d}:{secs:02d}"
