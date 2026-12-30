"""Paired level ablation for the twelve-category RQ1 replay (T-W8.01).

Run python -m research.rq1.replay_v2 from the repository root. Both arms use
the frozen v1 normalization rules and the same synthetic requests, capped
candidate sets and 24-hour labels. Only the level signal differs. The held-out
time fold is reported separately, and the output contains only aggregates.
"""

import hashlib
import json
import platform
import subprocess
from collections.abc import Mapping
from dataclasses import asdict, fields, replace
from pathlib import Path
from random import Random
from statistics import mean, quantiles
from unittest.mock import patch
from uuid import UUID

from gatherx.ml.recommend.ranker import FEATURE_SCHEMA, Candidate, UserContext, features
from gatherx.ml.recommend.weighted import MMR_LAMBDA, WEIGHTS, Signals, WeightedMmrRanker
from research.pipelines.temporal_split import fingerprint
from research.rq1 import model, simulator
from research.rq1.config import (
    BOOTSTRAP_DRAWS,
    BOOTSTRAP_SEED,
    CANDIDATE_CAP,
    LABEL_WINDOW,
    K,
    SimConfig,
    fold_days,
    fold_end,
    myt_day,
)
from research.rq1.labels import attribute
from research.rq1.metrics import ndcg_at_k, recall_at_k
from research.rq1.replay import CandidateV1, Replay, Snapshot
from research.rq1.signals import Rules, normalise

VERSION = "replay-v2"
SEEDS = (80101, 80102, 80103)
CATEGORIES = (
    "sports",
    "tabletop-games",
    "video-games",
    "outdoor-adventure",
    "fitness-wellness",
    "music-performance",
    "arts-crafts",
    "food-drink",
    "learning-workshops",
    "social-meetups",
    "volunteering",
    "culture-trips",
)
NO_LEVEL = {"food-drink", "social-meetups", "culture-trips"}
LEVEL_INDEX = {"beginner": 0, "intermediate": 1, "advanced": 2}
REPORTING_NOISE = 0.9
ARTIFACTS = Path("research/artifacts/rq1")
RULES_PATH = ARTIFACTS / "freeze-v1" / "freeze.json"
OUTPUT = ARTIFACTS / VERSION / "manifest.json"
CANDIDATE_FIELDS = tuple(field.name for field in fields(Candidate) if field.name != "level")


def _level(value: float) -> str:
    return "beginner" if value < 2.5 else "intermediate" if value < 3.5 else "advanced"


def level_fit(last: str | None, target: str) -> float | None:
    if last is None or last not in LEVEL_INDEX or target not in LEVEL_INDEX:
        return None
    return 1.0 - abs(LEVEL_INDEX[last] - LEVEL_INDEX[target]) / 2


def _simulate(seed: int) -> tuple[model.Observed, dict[UUID, str]]:
    # Reuse the independent choice model at the new category cardinality. Scope the
    # catalogue override to simulation and leave the published simulator files intact.
    with patch.object(simulator, "CATEGORIES", CATEGORIES):
        world = simulator._World(seed, SimConfig())
        observed = world.run()
    activity_categories = {a.id: a.category for a in world.acts}
    reported_levels = {
        a.id: (
            "all_levels"
            if CATEGORIES[a.category] in NO_LEVEL or (a.skill_min, a.skill_max) == (1, 5)
            else _level(a.level)
        )
        for a in world.acts
    }
    people = {user.id: user for user in world.users}
    rng = Random(seed ^ 0x8A01)
    events = []
    for event in observed.events:
        if (
            event.user_id is not None
            and event.activity_id is not None
            and event.kind in (model.CONFIRMED, model.WAITLISTED)
            and event.value != "host"
        ):
            category = activity_categories[event.activity_id]
            if CATEGORIES[category] not in NO_LEVEL:
                value = people[event.user_id].skill[category] + rng.gauss(0, REPORTING_NOISE)
                event = replace(event, value=_level(value))
        events.append(event)

    # v2 has RSVP-time levels. Dropping signup ratings also removes v1's
    # pre-filter by the old skill range from the shared eligibility mask.
    profiles = tuple(replace(user, self_skill=()) for user in observed.users)
    return replace(observed, users=profiles, events=tuple(events)), reported_levels


class LevelReplay(Replay):
    def __init__(self, observed: model.Observed, levels: Mapping[UUID, str]) -> None:
        super().__init__(observed)
        self.levels = levels
        self.last_levels: dict[UUID, dict[UUID, str]] = {user.id: {} for user in observed.users}

    def _apply(self, event: model.Event) -> None:
        super()._apply(event)
        if (
            event.user_id is not None
            and event.activity_id is not None
            and event.kind in (model.CONFIRMED, model.WAITLISTED)
            and isinstance(event.value, str)
            and event.value in LEVEL_INDEX
        ):
            self.last_levels[event.user_id][self.activities[event.activity_id].category_id] = (
                event.value
            )

    def inputs(self, snapshot: Snapshot) -> tuple[UserContext, tuple[Candidate, ...]]:
        context = UserContext(
            generated_at=snapshot.context.generated_at,
            home_area_id=snapshot.context.home_area_id,
            pins=snapshot.context.pins,
            last_levels=dict(self.last_levels[snapshot.request.user_id]),
        )
        candidates = tuple(
            Candidate(
                level=self.levels[row.activity_id],
                **{name: getattr(row, name) for name in CANDIDATE_FIELDS},
            )
            for row in snapshot.candidates
        )
        return context, candidates


def _score(
    context: UserContext,
    candidates: tuple[Candidate, ...],
    previous: Snapshot,
    positives: frozenset[UUID],
    rules: Rules,
) -> tuple[dict[str, float], bool]:
    old: dict[UUID, CandidateV1] = {row.activity_id: row for row in previous.candidates}
    base = {
        item.activity_id: normalise(
            previous.evidence[item.activity_id], old[item.activity_id], rules
        )
        for item in candidates
    }
    skills = {
        item.activity_id: level_fit(context.last_levels.get(item.category_id), item.level)
        for item in candidates
    }

    def with_level(_: UserContext, item: Candidate) -> Signals:
        return replace(base[item.activity_id], skill=skills[item.activity_id])

    methods = {
        "with_level": WeightedMmrRanker(with_level),
        "without_level": WeightedMmrRanker(lambda _, item: base[item.activity_id]),
    }
    metrics = {}
    for name, ranker in methods.items():
        order = [ranked.activity_id for ranked in ranker.rank(context, candidates)]
        metrics[f"{name}_ndcg10"] = ndcg_at_k(order, positives, K)
        metrics[f"{name}_recall10"] = recall_at_k(order, positives, K)
    return metrics, any(skill is not None for skill in skills.values())


def _evaluate(
    seed: int,
    rules: Rules,
) -> tuple[dict[str, object], list[tuple[float, int]], list[dict[str, float]]]:
    observed, levels = _simulate(seed)
    replay = LevelReplay(observed, levels)
    snapshot_ids = {}
    digest = hashlib.sha256()
    populated = set()
    for request in observed.requests:
        snapshot = replay.snapshot(request)
        context, candidates = replay.inputs(snapshot)
        snapshot_ids[request.id] = frozenset(c.activity_id for c in candidates)
        populated.update(c.category_id for c in candidates)
        digest.update(
            fingerprint([snapshot.digest, [features(context, c) for c in candidates]]).encode()
        )
    labels = attribute(observed, snapshot_ids)

    test_days = fold_days()["test"]
    held_out = [
        r
        for r in observed.requests
        if myt_day(r.at) in test_days and r.at + LABEL_WINDOW <= fold_end("test")
    ]
    evaluable = {r.id for r in held_out if labels[r.id].positives}
    replay = LevelReplay(observed, levels)
    rows = []
    totals = {user.id: (0.0, 0) for user in observed.users}
    with_level = 0
    for request in observed.requests:
        if request.id not in evaluable:
            replay.advance(request.at)
            continue
        snapshot = replay.snapshot(request)
        context, candidates = replay.inputs(snapshot)
        if frozenset(c.activity_id for c in candidates) != snapshot_ids[request.id]:
            raise ValueError("Ranking must use the frozen candidate set")
        scores, has_level = _score(
            context, candidates, snapshot, labels[request.id].positives, rules
        )
        rows.append(scores)
        with_level += has_level
        delta = scores["with_level_ndcg10"] - scores["without_level_ndcg10"]
        total, count = totals[request.user_id]
        totals[request.user_id] = (total + delta, count + 1)
    if not rows or set(observed.categories) != populated:
        raise ValueError("Replay requires held-out positives and coverage of all twelve categories")
    report = {
        "seed": seed,
        "all_requests": len(observed.requests),
        "held_out_matured_requests": len(held_out),
        "held_out_empty_inventory": sum(not snapshot_ids[r.id] for r in held_out),
        "held_out_evaluable_requests": len(rows),
        "held_out_evaluable_with_level_input": with_level,
        "held_out_positives_outside_candidates": sum(labels[r.id].outside for r in held_out),
        "candidate_categories": len(populated),
        "snapshots_sha256": digest.hexdigest(),
        "means": {name: mean(row[name] for row in rows) for name in rows[0]},
    }
    return report, list(totals.values()), rows


def _interval(per_seed: list[list[tuple[float, int]]]) -> tuple[float, float]:
    rng = Random(BOOTSTRAP_SEED)
    estimates = []
    for _ in range(BOOTSTRAP_DRAWS):
        total, count = 0.0, 0
        for seed in per_seed:
            for value, n in rng.choices(seed, k=len(seed)):
                total += value
                count += n
        if count:
            estimates.append(total / count)
    cuts = quantiles(estimates, n=200, method="inclusive")
    return cuts[4], cuts[194]


def main() -> None:
    if OUTPUT.exists():
        raise FileExistsError(OUTPUT)
    rules = Rules(**json.loads(RULES_PATH.read_text(encoding="utf-8"))["selected_rules"])
    results, bootstrap, rows = [], [], []
    for seed in SEEDS:
        result, sample, scores = _evaluate(seed, rules)
        results.append(result)
        bootstrap.append(sample)
        rows.extend(scores)
        print(f"Seed {seed}: {len(scores)} evaluable held-out requests", flush=True)
    means = {name: mean(row[name] for row in rows) for name in rows[0]}
    result = {
        "version": VERSION,
        "feature_schema": FEATURE_SCHEMA,
        "source_commit": subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip(),
        "python": platform.python_version(),
        "categories": CATEGORIES,
        "seeds": SEEDS,
        "simulator": asdict(SimConfig()),
        "rsvp_reporting_noise_sd": REPORTING_NOISE,
        "test_days_myt": [fold_days()["test"].start, fold_days()["test"].stop - 1],
        "cutoff_k": K,
        "candidate_cap": CANDIDATE_CAP,
        "label_window_hours": LABEL_WINDOW.total_seconds() / 3600,
        "weights": dict(WEIGHTS),
        "mmr_lambda": MMR_LAMBDA,
        "fixed_normalization_rules": asdict(rules),
        "fixed_rules_source_sha256": hashlib.sha256(RULES_PATH.read_bytes()).hexdigest(),
        "script_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        "per_seed": results,
        "pooled_held_out_means": means,
        "with_level_minus_without_level_ndcg10": (
            means["with_level_ndcg10"] - means["without_level_ndcg10"]
        ),
        "paired_95pct_interval_resampling_users_within_seed": _interval(bootstrap),
        "bootstrap_draws": BOOTSTRAP_DRAWS,
        "bootstrap_seed": BOOTSTRAP_SEED,
        "limits": [
            "Synthetic choices with latent preferences are not observed product outcomes.",
            "The v2 eligibility replay retains the v1 radius, overlap, and availability filters.",
            "RSVP level reports are noisy independent draws at the event time.",
            "The rankers differ only in level fit; scale rules are frozen from the v1 validation.",
        ],
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with OUTPUT.open("x", encoding="utf-8", newline="\n") as stream:
        json.dump(result, stream, indent=2, sort_keys=True, allow_nan=False)
        stream.write("\n")
    print(
        json.dumps(
            {
                key: result[key]
                for key in (
                    "pooled_held_out_means",
                    "with_level_minus_without_level_ndcg10",
                    "paired_95pct_interval_resampling_users_within_seed",
                )
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
