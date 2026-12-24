import random
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest

from gatherx.ml.recommend.popularity import PopularityRanker
from gatherx.ml.recommend.ranker import Candidate, UserContext, config_hash
from gatherx.ml.recommend.weighted import (
    WEIGHTS,
    Signals,
    WeightedMmrRanker,
    WeightedRanker,
    mmr_order,
    relevance,
    similarity,
    weighted_order,
)

NOW = datetime(2030, 3, 1, 9, tzinfo=UTC)
CONTEXT = UserContext(generated_at=NOW, home_area_id=None, pins=(), last_levels={})
FUTSAL, BADMINTON, BOARD = uuid4(), uuid4(), uuid4()
VENUE_A, VENUE_B = uuid4(), uuid4()


def _candidate(
    hours: float, category: UUID, venue: UUID, activity_id: UUID | None = None
) -> Candidate:
    start = NOW + timedelta(hours=hours)
    return Candidate(
        activity_id=activity_id or uuid4(),
        category_id=category,
        venue_id=venue,
        area_id=uuid4(),
        starts_at=start,
        ends_at=start + timedelta(hours=2),
        min_players=4,
        max_players=8,
        waitlist_capacity=2,
        fee_minor_units=0,
        level="all_levels",
        occupied=3,
        waitlisted=0,
    )


def test_weights_sum_to_one() -> None:
    assert sum(WEIGHTS.values()) == pytest.approx(1.0)


def test_relevance_uses_the_section_11_weights() -> None:
    signals = Signals(1.0, 0.5, 0.0, 1.0, 0.5, 0.0)
    assert relevance(signals) == pytest.approx(0.30 + 0.10 + 0.15 + 0.05)


def test_missing_signals_are_renormalised_never_scored_as_zero() -> None:
    cold = Signals(interest=0.8, skill=None, distance=0.6, time=None, social=None, urgency=0.4)
    expected = (0.30 * 0.8 + 0.20 * 0.6 + 0.05 * 0.4) / (0.30 + 0.20 + 0.05)
    assert relevance(cold) == pytest.approx(expected)
    assert relevance(Signals(urgency=0.4)) == pytest.approx(0.4)
    assert relevance(cold) > relevance(
        Signals(interest=0.8, skill=0.0, distance=0.6, time=0.0, social=0.0, urgency=0.4)
    )


def test_relevance_rejects_no_signals_and_out_of_range_values() -> None:
    with pytest.raises(ValueError):
        relevance(Signals())
    for bad in (-0.01, 1.01):
        with pytest.raises(ValueError):
            relevance(Signals(interest=bad))


def test_similarity_components_and_the_three_hour_boundary() -> None:
    base = _candidate(0, FUTSAL, VENUE_A)
    assert similarity(base, base) == pytest.approx(1.0)
    assert similarity(base, _candidate(0, BADMINTON, VENUE_B)) == pytest.approx(0.2)
    assert similarity(base, _candidate(10, FUTSAL, VENUE_B)) == pytest.approx(0.6)
    assert similarity(base, _candidate(10, BADMINTON, VENUE_A)) == pytest.approx(0.2)
    assert similarity(base, _candidate(3, BADMINTON, VENUE_B)) == pytest.approx(0.2)
    just_over = _candidate(3, BADMINTON, VENUE_B)
    just_over = Candidate(
        **{**just_over.__dict__, "starts_at": just_over.starts_at + timedelta(seconds=1)}
    )
    assert similarity(base, just_over) == 0.0
    assert similarity(base, just_over) == similarity(just_over, base)


def test_mmr_demotes_a_near_duplicate_below_a_different_activity() -> None:
    a = _candidate(1, FUTSAL, VENUE_A)
    twin = _candidate(2, FUTSAL, VENUE_A)  # Sim(a, twin) = 1.0
    other = _candidate(48, BOARD, VENUE_B)  # Sim(a, other) = 0
    rel = {a.activity_id: 0.9, twin.activity_id: 0.8, other.activity_id: 0.5}
    order = mmr_order([twin, other, a], rel, 0.7)
    assert [c.activity_id for c, _ in order] == [a.activity_id, other.activity_id, twin.activity_id]
    # twin: 0.7 * 0.8 - 0.3 * 1.0 = 0.26; other: 0.7 * 0.5 = 0.35
    assert order[0][1] == pytest.approx(0.63)
    assert order[1][1] == pytest.approx(0.35)
    assert order[2][1] == pytest.approx(0.7 * 0.8 - 0.3 * max(1.0, 0.0))


def test_mmr_matches_its_definition_at_every_step() -> None:
    rng = random.Random(7)
    items = [
        _candidate(rng.uniform(1, 40), rng.choice((FUTSAL, BADMINTON, BOARD)), rng.choice(venues))
        for venues in [(VENUE_A, VENUE_B)] * 40
    ]
    rel = {c.activity_id: rng.random() for c in items}
    selected: list[Candidate] = []
    for candidate, score in mmr_order(items, rel):

        def value(c: Candidate) -> float:
            nearest = max((similarity(c, s) for s in selected), default=0.0)
            return 0.7 * rel[c.activity_id] - (1 - 0.7) * nearest

        assert score == pytest.approx(value(candidate))
        assert score == pytest.approx(max(value(c) for c in items if c not in selected))
        selected.append(candidate)
    assert len(selected) == len(items)


def test_lambda_one_is_pure_relevance_order() -> None:
    items = [_candidate(h, FUTSAL, VENUE_A) for h in (5, 1, 9, 3)]
    rel = {c.activity_id: r for c, r in zip(items, (0.2, 0.9, 0.5, 0.7), strict=True)}
    assert [c for c, _ in mmr_order(items, rel, 1.0)] == [c for c, _ in weighted_order(items, rel)]


def test_ties_resolve_by_soonest_start_then_id_whatever_the_input_order() -> None:
    ids = sorted(uuid4() for _ in range(6))
    items = [_candidate(5, FUTSAL, VENUE_A, i) for i in ids] + [_candidate(1, FUTSAL, VENUE_A)]
    rel = {c.activity_id: 0.5 for c in items}
    for seed in range(10):
        shuffled = items[:]
        random.Random(seed).shuffle(shuffled)
        order = [c.activity_id for c, _ in weighted_order(shuffled, rel)]
        assert order[0] == items[-1].activity_id
        assert order[1:] == ids


def test_rankers_return_every_candidate_with_ranks_and_scores() -> None:
    items = [_candidate(h, c, VENUE_A) for h, c in ((1, FUTSAL), (2, FUTSAL), (30, BOARD))]
    levels = {items[0].activity_id: 0.9, items[1].activity_id: 0.8, items[2].activity_id: 0.5}

    def signals(_: UserContext, candidate: Candidate) -> Signals:
        return Signals(interest=levels[candidate.activity_id])

    plain = WeightedRanker(signals).rank(CONTEXT, items)
    mmr = WeightedMmrRanker(signals).rank(CONTEXT, items)
    assert [r.rank for r in plain] == [1, 2, 3] == [r.rank for r in mmr]
    assert {r.activity_id for r in mmr} == set(levels)
    assert [r.final_score for r in plain] == [r.relevance_score for r in plain]
    assert mmr[1].activity_id == items[2].activity_id
    assert WeightedMmrRanker(signals, 0.5).config != WeightedMmrRanker(signals).config
    assert config_hash(WeightedMmrRanker(signals).config) != config_hash(
        WeightedRanker(signals).config
    )


def test_popularity_orders_by_members_then_start_then_id() -> None:
    items = [_candidate(h, FUTSAL, VENUE_A) for h in (3, 1, 2, 2)]
    counts = {
        items[0].activity_id: 5,
        items[1].activity_id: 2,
        items[2].activity_id: 2,
        items[3].activity_id: 2,
    }
    ranker = PopularityRanker(lambda _, c: counts[c.activity_id])
    ranked = ranker.rank(CONTEXT, items)
    assert [r.activity_id for r in ranked][:2] == [items[0].activity_id, items[1].activity_id]
    assert [r.activity_id for r in ranked][2:] == sorted(
        [items[2].activity_id, items[3].activity_id]
    )
    assert [r.rank for r in ranked] == [1, 2, 3, 4]
