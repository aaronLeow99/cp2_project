"""The pure For You v0 ranker and the stored feature schema (T-W2.02, ADR 0014)."""

import random
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from gatherx.ml.recommend.chronological import CANDIDATE_CAP, ChronologicalRanker, K
from gatherx.ml.recommend.ranker import Candidate, UserContext, config_hash, features

NOW = datetime(2030, 3, 1, 9, tzinfo=UTC)
BADMINTON, FUTSAL = uuid4(), uuid4()
AREA = uuid4()


def _candidate(
    hours: float, activity_id: UUID | None = None, category: UUID = BADMINTON
) -> Candidate:
    start = NOW + timedelta(hours=hours)
    return Candidate(
        activity_id=activity_id or uuid4(),
        category_id=category,
        venue_id=uuid4(),
        area_id=AREA,
        starts_at=start,
        ends_at=start + timedelta(hours=2),
        min_players=4,
        max_players=8,
        waitlist_capacity=2,
        fee_minor_units=1000,
        level="all_levels",
        occupied=3,
        waitlisted=0,
    )


CONTEXT = UserContext(
    generated_at=NOW,
    home_area_id=AREA,
    pins=(FUTSAL, BADMINTON),
    last_levels={BADMINTON: "intermediate"},
)


def test_ranks_every_candidate_soonest_first_with_negative_start_scores() -> None:
    candidates = [_candidate(hours) for hours in (30, 2, 12)]

    ranked = ChronologicalRanker().rank(CONTEXT, candidates)

    assert [row.activity_id for row in ranked] == [candidates[i].activity_id for i in (1, 2, 0)]
    assert [row.rank for row in ranked] == [1, 2, 3]
    for row in ranked:
        start = next(c.starts_at for c in candidates if c.activity_id == row.activity_id)
        assert row.relevance_score == row.final_score == -start.timestamp()


def test_ties_break_by_activity_id_whatever_the_input_order() -> None:
    ids = [uuid4() for _ in range(12)]
    candidates = [_candidate(5, activity_id) for activity_id in ids]
    expected = sorted(ids)
    for seed in range(20):
        shuffled = candidates[:]
        random.Random(seed).shuffle(shuffled)
        ranked = ChronologicalRanker().rank(CONTEXT, shuffled)
        assert [row.activity_id for row in ranked] == expected


def test_empty_input_ranks_nothing() -> None:
    assert ChronologicalRanker().rank(CONTEXT, []) == []


def test_config_names_k_and_the_candidate_cap_and_hashes_canonically() -> None:
    config = ChronologicalRanker.config
    assert (config["k"], config["candidate_cap"]) == (K, CANDIDATE_CAP) == (10, 200)
    digest = config_hash(config)
    assert len(digest) == 64 and int(digest, 16) >= 0
    assert config_hash(dict(reversed(list(config.items())))) == digest
    assert config_hash({**config, "k": 11}) != digest


def test_features_are_relative_to_the_request_time() -> None:
    candidate = _candidate(26, category=BADMINTON)
    other = _candidate(3, category=uuid4())

    values = features(CONTEXT, candidate)

    assert values["lead_seconds"] == 26 * 3600
    assert values["duration_seconds"] == 7200
    assert values["pinned_position"] == 2
    assert values["last_level"] == "intermediate"
    assert values["level"] == "all_levels"
    assert values["same_area"] is True
    assert values["starts_at"] == candidate.starts_at.isoformat()
    assert features(CONTEXT, other)["pinned_position"] is None
    assert features(CONTEXT, other)["last_level"] is None
