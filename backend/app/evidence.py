"""字幕证据模型、ID 校验与时间补全。"""

from pydantic import BaseModel

from videonote import SubtitleCue, format_timestamp


class EvidenceRef(BaseModel):
    cue_id: str
    start: float
    timestamp: str


def valid_sorted_cue_ids(
    cue_ids: list[str],
    cue_map: dict[str, SubtitleCue],
) -> list[str]:
    """过滤不存在/重复的 ID，并按字幕开始时间排序。"""
    seen: set[str] = set()
    valid_ids: list[str] = []

    for cue_id in cue_ids:
        if cue_id in cue_map and cue_id not in seen:
            seen.add(cue_id)
            valid_ids.append(cue_id)

    return sorted(valid_ids, key=lambda cue_id: cue_map[cue_id].start)


def build_evidence(
    cue_ids: list[str],
    cue_map: dict[str, SubtitleCue],
) -> list[EvidenceRef]:
    return [
        EvidenceRef(
            cue_id=cue_id,
            start=cue_map[cue_id].start,
            timestamp=format_timestamp(cue_map[cue_id].start),
        )
        for cue_id in cue_ids
    ]
