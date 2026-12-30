"""Weighted relevance and MMR re-ranking (system_design §11.1 steps 2 and 3, T-6.08).

Pure and deterministic. The caller supplies the six [0, 1] signals of each candidate, read at
`generated_at` (INV-10); this module only combines and orders them. A missing signal is renormalised
away, never scored as 0. Weights, λ and the similarity are the §11.1 defaults: they change only
before the pre-pilot freeze.
"""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from uuid import UUID

from gatherx.ml.recommend.ranker import Candidate, Json, Ranked, UserContext

K = 10
WEIGHTS: Mapping[str, float] = {
    "interest": 0.30,
    "skill": 0.20,
    "distance": 0.20,
    "time": 0.15,
    "social": 0.10,
    "urgency": 0.05,
}
MMR_LAMBDA = 0.70
SIMILARITY_WEIGHTS: Mapping[str, float] = {"category": 0.6, "venue": 0.2, "start": 0.2}
SIMILARITY_WINDOW = timedelta(hours=3)


@dataclass(frozen=True)
class Signals:
    """The §11.1 relevance signals, each in [0, 1] or `None` when it cannot be computed."""

    interest: float | None = None
    skill: float | None = None
    distance: float | None = None
    time: float | None = None
    social: float | None = None
    urgency: float | None = None

    def present(self) -> dict[str, float]:
        values = {name: getattr(self, name) for name in WEIGHTS}
        return {name: value for name, value in values.items() if value is not None}


type SignalSource = Callable[[UserContext, Candidate], Signals]


def relevance(signals: Signals, weights: Mapping[str, float] = WEIGHTS) -> float:
    """`Rel` with the weights of the present signals renormalised to sum to 1."""
    present = signals.present()
    if not present:
        raise ValueError("At least one relevance signal is required")
    if any(not 0.0 <= value <= 1.0 for value in present.values()):
        raise ValueError("Relevance signals must lie in [0, 1]")
    total = sum(weights[name] for name in present)
    if total <= 0:
        raise ValueError("At least one signal must have positive weight")
    return sum(weights[name] * value for name, value in present.items()) / total


def similarity(first: Candidate, second: Candidate) -> float:
    """`Sim(a, b)` of §11.1: category 0.6, venue 0.2, start times within 3 h 0.2."""
    close = abs(first.starts_at - second.starts_at) <= SIMILARITY_WINDOW
    return (
        SIMILARITY_WEIGHTS["category"] * (first.category_id == second.category_id)
        + SIMILARITY_WEIGHTS["venue"] * (first.venue_id == second.venue_id)
        + SIMILARITY_WEIGHTS["start"] * close
    )


def _tie_key(candidate: Candidate, rel: float) -> tuple[float, datetime, UUID]:
    return (-rel, candidate.starts_at, candidate.activity_id)


def weighted_order(
    candidates: Sequence[Candidate], rel: Mapping[UUID, float]
) -> list[tuple[Candidate, float]]:
    """Relevance order, ties by soonest start then activity ID."""
    ordered = sorted(candidates, key=lambda c: _tie_key(c, rel[c.activity_id]))
    return [(candidate, rel[candidate.activity_id]) for candidate in ordered]


def mmr_order(
    candidates: Sequence[Candidate], rel: Mapping[UUID, float], lam: float = MMR_LAMBDA
) -> list[tuple[Candidate, float]]:
    """Greedy MMR over every candidate: `λ Rel(a) - (1 - λ) max_{b in S} Sim(a, b)`.

    The first pick has an empty selected set, so it is the most relevant candidate. Ties are
    resolved by relevance, soonest start and activity ID.
    """
    if not 0.0 <= lam <= 1.0:
        raise ValueError("λ must lie in [0, 1]")
    remaining = list(candidates)
    max_similarity = {c.activity_id: 0.0 for c in candidates}
    result: list[tuple[Candidate, float]] = []
    while remaining:
        scored = [
            (
                lam * rel[c.activity_id] - (1 - lam) * max_similarity[c.activity_id],
                c,
            )
            for c in remaining
        ]
        best_score, best = min(
            scored, key=lambda pair: (-pair[0], *_tie_key(pair[1], rel[pair[1].activity_id]))
        )
        remaining.remove(best)
        result.append((best, best_score))
        for candidate in remaining:
            key = candidate.activity_id
            max_similarity[key] = max(max_similarity[key], similarity(candidate, best))
    return result


def _ranked(rows: Sequence[tuple[Candidate, float]], rel: Mapping[UUID, float]) -> list[Ranked]:
    return [
        Ranked(c.activity_id, rank, rel[c.activity_id], score)
        for rank, (c, score) in enumerate(rows, start=1)
    ]


def _config(ranker: str, extra: Mapping[str, Json]) -> dict[str, Json]:
    return {
        "ranker": ranker,
        "weights": dict(WEIGHTS),
        "missing_signals": "renormalise the remaining weights",
        "k": K,
        **extra,
    }


class WeightedRanker:
    """Relevance only (ablation in §11.3)."""

    version = "weighted-v1"

    def __init__(self, signals: SignalSource) -> None:
        self._signals = signals
        self.config: Mapping[str, Json] = _config("weighted", {})

    def rank(self, context: UserContext, candidates: Sequence[Candidate]) -> list[Ranked]:
        rel = {c.activity_id: relevance(self._signals(context, c)) for c in candidates}
        return _ranked(weighted_order(candidates, rel), rel)


class WeightedMmrRanker:
    """Relevance re-ranked with MMR (the proposed method in §11.3)."""

    version = "weighted-mmr-v1"

    def __init__(
        self,
        signals: SignalSource,
        lam: float = MMR_LAMBDA,
        *,
        weights: Mapping[str, float] = WEIGHTS,
        version: str = "weighted-mmr-v1",
        configuration: Mapping[str, Json] | None = None,
    ) -> None:
        self.version = version
        self._signals = signals
        self._lam = lam
        self._weights = dict(weights)
        self.config: Mapping[str, Json] = _config(
            "weighted_mmr",
            {
                "lambda": lam,
                "similarity": dict(SIMILARITY_WEIGHTS),
                "similarity_window_seconds": int(SIMILARITY_WINDOW.total_seconds()),
                "weights": dict(weights),
                **(configuration or {}),
            },
        )

    def rank(self, context: UserContext, candidates: Sequence[Candidate]) -> list[Ranked]:
        rel = {
            c.activity_id: relevance(self._signals(context, c), self._weights) for c in candidates
        }
        return _ranked(mmr_order(candidates, rel, self._lam), rel)
