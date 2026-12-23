"""轻量字幕检索。

第一版不引入向量数据库或 embedding 服务：
- 英文/数字按词切分；
- 中文按二元字组切分；
- 使用 BM25-lite 计算相关性。

优点是确定性强、无需额外依赖、便于测试；缺点是对语义改写和同义表达召回有限，
后续可以替换为向量检索或 Dify 知识库检索。
"""

from __future__ import annotations

import math
import re
from collections import Counter
from dataclasses import dataclass

from videonote import SubtitleCue

_WORD_RE = re.compile(r"[a-z0-9]+")
_CJK_RUN_RE = re.compile(r"[\u4e00-\u9fff]+")


def tokenize(text: str) -> list[str]:
    """把文本切成适合词项匹配的 token。"""
    lowered = text.lower()
    tokens = _WORD_RE.findall(lowered)

    for run in _CJK_RUN_RE.findall(lowered):
        if len(run) == 1:
            tokens.append(run)
            continue

        # 例如“考试范围” -> 考试、试范、范围。
        tokens.extend(run[index : index + 2] for index in range(len(run) - 1))

    return tokens


@dataclass
class RetrievalHit:
    cue_id: str
    score: float


class LexicalRetriever:
    def __init__(
        self,
        cues: list[SubtitleCue],
        k1: float = 1.5,
        b: float = 0.75,
    ) -> None:
        self.cues = cues
        self.cue_map = {cue.id: cue for cue in cues}
        self.k1 = k1
        self.b = b

        self._tokens = {cue.id: tokenize(cue.text) for cue in cues}
        self._term_freq = {
            cue_id: Counter(tokens) for cue_id, tokens in self._tokens.items()
        }
        self._doc_len = {
            cue_id: len(tokens) for cue_id, tokens in self._tokens.items()
        }

        total_length = sum(self._doc_len.values())
        self.avgdl = total_length / len(cues) if cues else 0.0

        document_frequency: Counter[str] = Counter()
        for frequencies in self._term_freq.values():
            document_frequency.update(frequencies.keys())

        document_count = len(cues)
        self._idf = {
            term: math.log(
                1
                + (document_count - frequency + 0.5) / (frequency + 0.5)
            )
            for term, frequency in document_frequency.items()
        }

    def search(self, query: str, top_k: int = 8) -> list[RetrievalHit]:
        query_terms = set(tokenize(query))
        if not query_terms or not self.cues:
            return []

        hits: list[RetrievalHit] = []

        for cue_id, frequencies in self._term_freq.items():
            score = 0.0
            doc_len = self._doc_len[cue_id]
            length_norm = 1 - self.b + self.b * (
                doc_len / self.avgdl if self.avgdl else 0.0
            )

            for term in query_terms:
                tf = frequencies.get(term, 0)
                if tf == 0:
                    continue

                idf = self._idf.get(term, 0.0)
                numerator = tf * (self.k1 + 1)
                denominator = tf + self.k1 * length_norm
                score += idf * numerator / denominator

            if score > 0:
                hits.append(RetrievalHit(cue_id=cue_id, score=score))

        hits.sort(key=lambda hit: hit.score, reverse=True)
        return hits[:top_k]


def expand_with_neighbors(
    cue_ids: list[str],
    ordered_cue_ids: list[str],
    radius: int = 1,
) -> list[str]:
    """给命中的字幕补充前后文，避免模型只看到孤立句子。"""
    if not cue_ids:
        return []

    index_by_id = {cue_id: index for index, cue_id in enumerate(ordered_cue_ids)}
    selected_indexes: set[int] = set()
    last_index = len(ordered_cue_ids) - 1

    for cue_id in cue_ids:
        center = index_by_id.get(cue_id)
        if center is None:
            continue

        start = max(0, center - radius)
        end = min(last_index, center + radius)
        selected_indexes.update(range(start, end + 1))

    return [ordered_cue_ids[index] for index in sorted(selected_indexes)]


def select_qa_context(
    cues: list[SubtitleCue],
    query: str,
    top_k: int = 8,
    radius: int = 1,
    full_context_char_budget: int = 8000,
) -> list[SubtitleCue]:
    """选择问答上下文。

    短视频直接给全量字幕，避免词面不匹配导致“整除/除法”这类问题漏召回；
    长视频仍走 BM25-lite 和相邻字幕扩展。估算长度时预留 cue_id、时间戳和换行开销。
    """
    if not cues:
        return []

    estimated_context_length = sum(len(cue.text) + 24 for cue in cues)
    if estimated_context_length <= full_context_char_budget:
        return list(cues)

    retriever = LexicalRetriever(cues)
    hits = retriever.search(query, top_k=top_k)
    if not hits:
        return []

    ordered_ids = [cue.id for cue in cues]
    cue_map = {cue.id: cue for cue in cues}
    context_ids = expand_with_neighbors(
        [hit.cue_id for hit in hits],
        ordered_ids,
        radius=radius,
    )
    return [cue_map[cue_id] for cue_id in context_ids]
