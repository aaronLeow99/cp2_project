"""Serving weights, versions and signals of weighted + MMR (system_design §11.1, T-W8.01).

The signals follow the RQ1 replay with the scales frozen in `freeze-v1`. The level has weight 0:
replay-v2 found no gain from it. Browse mode also gives distance weight 0, because no home place
takes part in it (ADR 0027), and reads interests, never the pins.
"""

from collections import Counter
from collections.abc import Mapping, Sequence
from datetime import datetime, timedelta, timezone
from math import exp
from uuid import UUID

from gatherx.ml.recommend.chronological import CANDIDATE_CAP
from gatherx.ml.recommend.ranker import Candidate, UserContext
from gatherx.ml.recommend.weighted import WEIGHTS, Signals, WeightedMmrRanker

# v2 and v3 with the `signals` the ranker used. Never pooled with rows of another version.
FEATURE_SCHEMA = "rq1-candidate-v4"
BROWSE_FEATURE_SCHEMA = "rq1-candidate-v5"
HISTORY_LIMIT = 200
DISTANCE_KM = 12.0
SOCIAL_SATURATION = 4
URGENCY_HOURS = 168.0
PIN_WEIGHTS = (1.0, 0.7, 0.4)
MALAYSIA_TZ = timezone(timedelta(hours=8))


def _weights(*disabled: str) -> dict[str, float]:
    """The §11.1 weights with `disabled` at 0 and the rest scaled to sum to 1."""
    total = sum(weight for name, weight in WEIGHTS.items() if name not in disabled)
    return {name: 0.0 if name in disabled else weight / total for name, weight in WEIGHTS.items()}


def ranker(browse: bool, signals: Mapping[UUID, Signals]) -> WeightedMmrRanker:
    return WeightedMmrRanker(
        lambda _, candidate: signals[candidate.activity_id],
        weights=_weights("skill", "distance") if browse else _weights("skill"),
        version="weighted-mmr-browse-v1" if browse else "weighted-mmr-serving-v1",
        configuration={
            "candidate_cap": CANDIDATE_CAP,
            "history_limit": HISTORY_LIMIT,
            "interest_source": "active_interests" if browse else "ordered_pins",
            "distance_scale_km": None if browse else DISTANCE_KM,
            "social_saturation": SOCIAL_SATURATION,
            "urgency_hours": URGENCY_HOURS,
        },
    )


def _daypart(moment: datetime) -> int:
    local = moment.astimezone(MALAYSIA_TZ)
    part = 0 if local.hour < 12 else 1 if local.hour < 17 else 2 if local.hour < 21 else 3
    return part + 4 * (local.weekday() >= 5)


def candidate_signals(
    context: UserContext,
    candidates: Sequence[Candidate],
    history: Sequence[tuple[UUID, datetime]],
    distances: Mapping[UUID, float],
    peers: Mapping[UUID, int],
    *,
    browse: bool,
) -> dict[UUID, Signals]:
    category_counts = Counter(category for category, _ in history)
    dayparts = Counter(_daypart(start) for _, start in history)
    max_daypart = max(dayparts.values(), default=0)
    interests = (
        {category: 1.0 for category in context.interests}
        if browse
        else dict(zip(context.pins, PIN_WEIGHTS, strict=False))
    )
    result = {}
    for candidate in candidates:
        activity_id = candidate.activity_id
        category = candidate.category_id
        interest = interests.get(category, 0.0)
        if history:
            interest = (interest + category_counts[category] / len(history)) / 2
        distance = distances.get(activity_id)
        lead = (candidate.starts_at - context.generated_at).total_seconds() / 3600
        result[activity_id] = Signals(
            interest=interest,
            distance=exp(-distance / DISTANCE_KM) if distance is not None else None,
            time=(
                (dayparts[_daypart(candidate.starts_at)] + 1) / (max_daypart + 1)
                if len(history) >= 3
                else None
            ),
            social=min(1.0, peers.get(activity_id, 0) / SOCIAL_SATURATION) if history else None,
            urgency=exp(-lead / URGENCY_HOURS),
        )
    return result
