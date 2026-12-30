"""Ranking metrics for one request: binary relevance, cutoff K."""

import math
from collections.abc import Collection, Sequence
from itertools import combinations
from uuid import UUID

from gatherx.ml.recommend.ranker import Candidate
from gatherx.ml.recommend.weighted import similarity


def ndcg_at_k(order: Sequence[UUID], positives: Collection[UUID], k: int) -> float:
    if not positives:
        raise ValueError("NDCG needs at least one relevant candidate")
    dcg = sum(1 / math.log2(i + 2) for i, a in enumerate(order[:k]) if a in positives)
    ideal = sum(1 / math.log2(i + 2) for i in range(min(len(positives), k)))
    return dcg / ideal


def recall_at_k(order: Sequence[UUID], positives: Collection[UUID], k: int) -> float:
    if not positives:
        raise ValueError("Recall needs at least one relevant candidate")
    return len(set(order[:k]) & set(positives)) / len(positives)


def category_coverage(top: Sequence[Candidate], candidates: Sequence[Candidate]) -> float:
    """Categories in the list over categories among the candidates; needs a nonempty list."""
    return len({c.category_id for c in top}) / len({c.category_id for c in candidates})


def intra_list_diversity(top: Sequence[Candidate]) -> float:
    """Mean pairwise 1 - Sim; needs at least two items."""
    pairs = list(combinations(top, 2))
    return sum(1 - similarity(a, b) for a, b in pairs) / len(pairs)
