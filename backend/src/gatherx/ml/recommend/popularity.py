"""Baseline B in §11.3: most confirmed members first (T-6.08). Deterministic."""

from collections.abc import Callable, Mapping, Sequence

from gatherx.ml.recommend.chronological import K
from gatherx.ml.recommend.ranker import Candidate, Json, Ranked, UserContext

type MemberCount = Callable[[UserContext, Candidate], int]


class PopularityRanker:
    """Sort by the distinct non-host members confirmed at `generated_at`, then soonest start, ID."""

    version = "popularity-v1"
    config: Mapping[str, Json] = {
        "ranker": "popularity",
        "score": "distinct non-host confirmed members at generated_at",
        "order": ["score desc", "starts_at asc", "activity_id asc"],
        "k": K,
    }

    def __init__(self, members: MemberCount) -> None:
        self._members = members

    def rank(self, context: UserContext, candidates: Sequence[Candidate]) -> list[Ranked]:
        counts = {c.activity_id: self._members(context, c) for c in candidates}
        ordered = sorted(
            candidates, key=lambda c: (-counts[c.activity_id], c.starts_at, c.activity_id)
        )
        return [
            Ranked(c.activity_id, rank, float(counts[c.activity_id]), float(counts[c.activity_id]))
            for rank, c in enumerate(ordered, start=1)
        ]
