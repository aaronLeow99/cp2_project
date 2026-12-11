"""v0: soonest first (Baseline A in §11.3). Deterministic; ties broken by activity id."""

from collections.abc import Mapping, Sequence

from gatherx.ml.recommend.ranker import Candidate, Json, Ranked, UserContext

K = 10
CANDIDATE_CAP = 200


class ChronologicalRanker:
    version = "chronological-v0"
    config: Mapping[str, Json] = {
        "ranker": "chronological",
        "candidates": "published, not started, pinned category, home area",
        "order": ["starts_at asc", "activity_id asc"],
        "score": "-(starts_at unix seconds)",
        "k": K,
        "candidate_cap": CANDIDATE_CAP,
    }

    def rank(self, context: UserContext, candidates: Sequence[Candidate]) -> list[Ranked]:
        ordered = sorted(candidates, key=lambda c: (c.starts_at, c.activity_id))
        ranked = []
        for rank, candidate in enumerate(ordered, start=1):
            score = -candidate.starts_at.timestamp()
            ranked.append(Ranked(candidate.activity_id, rank, score, score))
        return ranked
