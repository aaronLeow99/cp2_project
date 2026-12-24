"""v0: soonest first (Baseline A in §11.3). Deterministic; ties broken by activity id.

chronological-v1 (T-W2.03) adds the §11.1 exclusions of hosted and joined activities to the
candidate rule; the ordering is unchanged.
"""

from collections.abc import Mapping, Sequence

from gatherx.ml.recommend.ranker import Candidate, Json, Ranked, UserContext

K = 10
CANDIDATE_CAP = 200


class ChronologicalRanker:
    version = "chronological-v1"
    config: Mapping[str, Json] = {
        "ranker": "chronological",
        "candidates": (
            "published, not started, pinned category, home area; "
            "not hosted by the user, no confirmed, offered or waitlisted RSVP by the user"
        ),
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


class BrowseChronologicalRanker(ChronologicalRanker):
    version = "chronological-browse-v1"
    config: Mapping[str, Json] = {
        **ChronologicalRanker.config,
        "candidates": (
            "published, not started, active interest category, saved browse region; "
            "not hosted by the user, no confirmed, offered or waitlisted RSVP by the user"
        ),
    }
