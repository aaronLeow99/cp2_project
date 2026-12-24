"""Serving weights, versions and signals of For You (system_design §11.1, T-W8.01)."""

import math
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest

from gatherx.ml.recommend.ranker import Candidate, UserContext, config_hash
from gatherx.ml.recommend.weighted import WEIGHTS, Signals
from gatherx.modules.recommend import scoring

NOW = datetime(2030, 3, 4, 2, tzinfo=UTC)  # Monday 10:00 in Malaysia
SPORTS, GAMES, MUSIC = uuid4(), uuid4(), uuid4()


def _candidate(hours: float, category: UUID) -> Candidate:
    start = NOW + timedelta(hours=hours)
    return Candidate(
        activity_id=uuid4(),
        category_id=category,
        venue_id=uuid4(),
        area_id=uuid4(),
        starts_at=start,
        ends_at=start + timedelta(hours=2),
        min_players=2,
        max_players=8,
        waitlist_capacity=2,
        fee_minor_units=0,
        level="all_levels",
        occupied=1,
        waitlisted=0,
    )


def _context(*, pins: tuple[UUID, ...] = (), interests: tuple[UUID, ...] = ()) -> UserContext:
    return UserContext(
        generated_at=NOW, home_area_id=None, pins=pins, last_levels={}, interests=interests
    )


def _signals(
    context: UserContext,
    candidate: Candidate,
    *,
    history: list[tuple[UUID, datetime]] | None = None,
    km: float | None = None,
    peers: int = 0,
    browse: bool = False,
) -> Signals:
    key = candidate.activity_id
    return scoring.candidate_signals(
        context,
        [candidate],
        history or [],
        {} if km is None else {key: km},
        {key: peers},
        browse=browse,
    )[key]


@pytest.mark.parametrize(
    ("browse", "disabled"), [(False, {"skill"}), (True, {"skill", "distance"})]
)
def test_disabled_signals_have_no_weight_and_never_change_the_score(
    browse: bool, disabled: set[str]
) -> None:
    weights = scoring.ranker(browse, {}).config["weights"]
    assert isinstance(weights, dict)
    assert {name for name, weight in weights.items() if weight == 0} == disabled
    assert sum(float(str(weight)) for weight in weights.values()) == pytest.approx(1.0)
    kept = sum(weight for name, weight in WEIGHTS.items() if name not in disabled)
    assert weights["interest"] == pytest.approx(WEIGHTS["interest"] / kept)

    candidate = _candidate(5, SPORTS)
    base = Signals(interest=0.5, time=0.4, urgency=0.9)
    scores = set()
    for value in (None, 0.0, 1.0):
        signals = replace(base, **dict.fromkeys(disabled, value))
        ranker = scoring.ranker(browse, {candidate.activity_id: signals})
        (ranked,) = ranker.rank(_context(), [candidate])
        scores.add(round(ranked.relevance_score, 12))
    assert len(scores) == 1


def test_home_and_browse_never_share_a_version_schema_or_config() -> None:
    home, browse = scoring.ranker(False, {}), scoring.ranker(True, {})
    assert home.version != browse.version
    assert config_hash(home.config) != config_hash(browse.config)
    schemas = {scoring.FEATURE_SCHEMA, scoring.BROWSE_FEATURE_SCHEMA}
    assert len(schemas) == 2
    assert not schemas & {"rq1-candidate-v1", "rq1-candidate-v2", "rq1-candidate-v3"}


def test_browse_interest_ignores_pins() -> None:
    context = _context(pins=(GAMES, SPORTS), interests=(SPORTS, MUSIC))
    values = {
        category: _signals(context, _candidate(5, category), browse=True).interest
        for category in (SPORTS, GAMES, MUSIC)
    }
    assert values == {SPORTS: 1.0, GAMES: 0.0, MUSIC: 1.0}
    pinned = [_signals(context, _candidate(5, c)).interest for c in (GAMES, SPORTS, MUSIC)]
    assert pinned == [1.0, 0.7, 0.0]


def test_a_new_user_has_no_history_signals() -> None:
    signals = _signals(_context(pins=(SPORTS,)), _candidate(168, SPORTS), km=12.0, peers=3)
    assert signals.present() == {
        "interest": 1.0,
        "distance": pytest.approx(math.exp(-1)),
        "urgency": pytest.approx(math.exp(-1)),
    }


def test_history_sets_interest_time_and_social() -> None:
    monday_morning = NOW - timedelta(days=7)
    history = [
        (SPORTS, monday_morning),
        (SPORTS, monday_morning - timedelta(days=7)),
        (GAMES, monday_morning + timedelta(hours=10)),  # Monday 20:00 in Malaysia
    ]
    context = _context(pins=(GAMES,))
    morning = _signals(context, _candidate(1, SPORTS), history=history, peers=2)
    assert morning.interest == pytest.approx((0 + 2 / 3) / 2)
    assert morning.time == pytest.approx(1.0)
    assert morning.social == pytest.approx(0.5)
    evening = _signals(context, _candidate(10, GAMES), history=history, peers=9)
    assert evening.interest == pytest.approx((1 + 1 / 3) / 2)
    assert evening.time == pytest.approx(2 / 3)
    assert evening.social == 1.0
    assert _signals(context, _candidate(1, SPORTS), history=history[:2]).time is None
