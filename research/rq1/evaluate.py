"""Evaluate the four rankers on identical frozen candidate sets (T-6.08)."""

from collections import Counter
from collections.abc import Iterator, Mapping
from dataclasses import dataclass, field
from uuid import UUID

from gatherx.ml.recommend.chronological import ChronologicalRanker
from gatherx.ml.recommend.popularity import PopularityRanker
from gatherx.ml.recommend.ranker import Candidate, Ranker, UserContext
from gatherx.ml.recommend.weighted import Signals, WeightedMmrRanker, WeightedRanker
from research.pipelines.temporal_split import fingerprint
from research.rq1 import model as m
from research.rq1.config import (
    CANDIDATE_CAP,
    LABEL_WINDOW,
    K,
    SimConfig,
    fold_days,
    fold_end,
    myt_day,
)
from research.rq1.labels import RequestLabels, attribute
from research.rq1.metrics import category_coverage, intra_list_diversity, ndcg_at_k, recall_at_k
from research.rq1.replay import Replay, Snapshot
from research.rq1.signals import Rules, grid, normalise
from research.rq1.simulator import simulate

METHODS = ("chronological", "popularity", "weighted", "weighted_mmr")


@dataclass(frozen=True)
class Score:
    ndcg: float | None = None
    recall: float | None = None
    ndcg_verified: float | None = None
    recall_verified: float | None = None
    coverage: float | None = None
    diversity: float | None = None
    top_categories: tuple[UUID, ...] = ()


@dataclass(frozen=True)
class Record:
    seed: int
    fold: str
    user: UUID
    request: UUID
    candidates: int
    candidate_categories: tuple[UUID, ...]
    positives: int
    verified: int
    outside: int
    scores: Mapping[str, Score]


@dataclass
class Prepared:
    """One seed: the world, the frozen candidate sets and the attributed labels."""

    seed: int
    observed: m.Observed
    observed_sha256: str
    snapshots_sha256: str
    candidates: dict[UUID, frozenset[UUID]]
    counts: dict[UUID, int]
    eligible: dict[UUID, int]
    labels: dict[UUID, RequestLabels]
    folds: dict[UUID, str] = field(default_factory=dict)


def observed_checksum(observed: m.Observed) -> str:
    return fingerprint(
        [
            [str(a.id), a.starts_at.isoformat(), a.max_players, str(a.host_id)]
            for a in observed.activities
        ]
        + [
            [e.at.isoformat(), e.kind, str(e.user_id), str(e.activity_id), repr(e.value)]
            for e in observed.events
        ]
        + [[str(r.id), str(r.user_id), r.at.isoformat()] for r in observed.requests]
        + [
            [str(u.id), u.radius_km, [str(p) for p in u.pins], u.self_skill and len(u.self_skill)]
            for u in observed.users
        ]
    )


def prepare(seed: int, config: SimConfig | None = None) -> Prepared:
    observed = simulate(seed, config)
    replay = Replay(observed)
    candidates, counts, eligible, digests = {}, {}, {}, []
    for request in observed.requests:
        snapshot = replay.snapshot(request)
        candidates[request.id] = frozenset(c.activity_id for c in snapshot.candidates)
        counts[request.id] = len(snapshot.candidates)
        eligible[request.id] = snapshot.eligible
        digests.append(snapshot.digest)
    days = fold_days()
    folds = {
        r.id: fold
        for r in observed.requests
        for fold, span in days.items()
        if myt_day(r.at) in span
    }
    return Prepared(
        seed,
        observed,
        observed_checksum(observed),
        fingerprint(digests),
        candidates,
        counts,
        eligible,
        attribute(observed, candidates),
        folds,
    )


def matured(prepared: Prepared, fold: str) -> list[m.Request]:
    """Requests of a fold whose 24-hour label window ends inside it."""
    end = fold_end(fold)
    return [
        r
        for r in prepared.observed.requests
        if prepared.folds[r.id] == fold and r.at + LABEL_WINDOW <= end
    ]


def snapshots_for(prepared: Prepared, wanted: set[UUID]) -> Iterator[Snapshot]:
    """Rebuild the snapshots of the wanted requests with a fresh forward sweep."""
    replay = Replay(prepared.observed)
    for request in prepared.observed.requests:
        if request.id in wanted:
            snapshot = replay.snapshot(request)
            if (
                frozenset(c.activity_id for c in snapshot.candidates)
                != prepared.candidates[request.id]
            ):
                raise ValueError("A rebuilt snapshot differs from the frozen candidate set")
            yield snapshot
        else:
            replay.advance(request.at)


def rankers(snapshot: Snapshot, rules: Rules) -> dict[str, Ranker]:
    # The rankers see the app's Candidate type; replay-v1's own candidate keeps its skill range.
    v1 = {c.activity_id: c for c in snapshot.candidates}

    def signals(_: UserContext, candidate: Candidate) -> Signals:
        return normalise(snapshot.evidence[candidate.activity_id], v1[candidate.activity_id], rules)

    return {
        "chronological": ChronologicalRanker(),
        "popularity": PopularityRanker(lambda _, c: snapshot.evidence[c.activity_id].members),
        "weighted": WeightedRanker(signals),
        "weighted_mmr": WeightedMmrRanker(signals),
    }


def score_request(snapshot: Snapshot, labels: RequestLabels, rules: Rules) -> dict[str, Score]:
    by_id = {c.activity_id: c for c in snapshot.candidates}
    scores = {}
    for name, ranker in rankers(snapshot, rules).items():
        order = [row.activity_id for row in ranker.rank(snapshot.context, snapshot.candidates)]
        if set(order) != set(by_id) or len(order) != len(by_id):
            raise ValueError(f"{name} did not return the shared candidate set")
        top = [by_id[a] for a in order[:K]]
        scores[name] = Score(
            ndcg=ndcg_at_k(order, labels.positives, K) if labels.positives else None,
            recall=recall_at_k(order, labels.positives, K) if labels.positives else None,
            ndcg_verified=ndcg_at_k(order, labels.verified, K) if labels.verified else None,
            recall_verified=recall_at_k(order, labels.verified, K) if labels.verified else None,
            coverage=category_coverage(top, snapshot.candidates) if top else None,
            diversity=intra_list_diversity(top) if len(top) >= 2 else None,
            top_categories=tuple(c.category_id for c in top),
        )
    return scores


def records(prepared: Prepared, fold: str, rules: Rules) -> list[Record]:
    """Scores for every matured, nonempty request of the fold."""
    wanted = {r.id for r in matured(prepared, fold) if prepared.counts[r.id] > 0}
    out = []
    for snapshot in snapshots_for(prepared, wanted):
        labels = prepared.labels[snapshot.request.id]
        out.append(
            Record(
                prepared.seed,
                fold,
                snapshot.request.user_id,
                snapshot.request.id,
                len(snapshot.candidates),
                tuple(c.category_id for c in snapshot.candidates),
                len(labels.positives),
                len(labels.verified),
                labels.outside,
                score_request(snapshot, labels, rules),
            )
        )
    return out


def support(prepared: Prepared, fold: str) -> dict[str, int | float]:
    requests = [r for r in prepared.observed.requests if prepared.folds[r.id] == fold]
    done = matured(prepared, fold)
    nonempty = [r for r in done if prepared.counts[r.id] > 0]
    labels = prepared.labels
    sizes = [prepared.counts[r.id] for r in nonempty]
    return {
        "requests": len(requests),
        "truncated_window": len(requests) - len(done),
        "matured": len(done),
        "empty_inventory": len(done) - len(nonempty),
        "nonempty": len(nonempty),
        "evaluable_primary": sum(bool(labels[r.id].positives) for r in nonempty),
        "no_positive_primary": sum(not labels[r.id].positives for r in nonempty),
        "evaluable_verified": sum(bool(labels[r.id].verified) for r in nonempty),
        "positives_in_snapshot": sum(len(labels[r.id].positives) for r in nonempty),
        "positives_outside_snapshot": sum(labels[r.id].outside for r in done),
        "capped_requests": sum(prepared.eligible[r.id] > CANDIDATE_CAP for r in nonempty),
        "candidates_min": min(sizes, default=0),
        "candidates_mean": sum(sizes) / len(sizes) if sizes else 0.0,
        "candidates_max": max(sizes, default=0),
    }


def select_rules(prepared: list[Prepared]) -> tuple[Rules, list[dict[str, float | int]]]:
    """Pick the normalisation rules with the best pooled validation NDCG@10 for relevance only."""
    kept: dict[str, list[tuple[Snapshot, RequestLabels]]] = {"development": [], "validation": []}
    for item in prepared:
        for fold in kept:
            wanted = {
                r.id
                for r in matured(item, fold)
                if item.counts[r.id] > 0 and item.labels[r.id].positives
            }
            kept[fold].extend(
                (snapshot, item.labels[snapshot.request.id])
                for snapshot in snapshots_for(item, wanted)
            )
    table, best = [], None
    for rules in grid():
        row: dict[str, float | int] = rules.as_dict()
        for fold, rows in kept.items():
            values = []
            for snapshot, labels in rows:
                ranker = rankers(snapshot, rules)["weighted"]
                order = [r.activity_id for r in ranker.rank(snapshot.context, snapshot.candidates)]
                values.append(ndcg_at_k(order, labels.positives, K))
            row[f"{fold}_requests"] = len(values)
            row[f"{fold}_ndcg10"] = sum(values) / len(values)
        table.append(row)
        if best is None or row["validation_ndcg10"] > best[0]:  # type: ignore[operator]
            best = (row["validation_ndcg10"], rules)
    assert best is not None
    return best[1], table


def category_counts(items: list[Record], method: str) -> Counter[UUID]:
    counter: Counter[UUID] = Counter()
    for item in items:
        counter.update(item.scores[method].top_categories)
    return counter
