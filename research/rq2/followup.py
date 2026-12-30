"""Publish the fixed Bayesian comparison and exploratory history strata."""

import argparse
import csv
import json
from math import isclose
from pathlib import Path

import joblib
import numpy as np
from threadpoolctl import threadpool_limits

from research.pipelines.kaggle_asof import Example
from research.pipelines.temporal_split import fingerprint
from research.rq2.evaluation import DateBootstrap, brier_losses, reliability, scores
from research.rq2.models import (
    GROUPS,
    PARAMETERS,
    FittedModel,
    Probabilities,
    Targets,
    feature_rows,
)
from research.rq2.publish import BASELINES, Key, write_csv
from research.rq2.run import ROOT, digest, provenance, source_rows, write_json

PRIOR_STRENGTH = 10
BAYES = "beta_binomial"
BAYES_KEY: Key = ("shared", BAYES, "baseline")
V1 = ROOT / "research/artifacts/rq2/publication-v1"
LOCAL = ROOT / "research/artifacts/rq2-local"


def bayesian_no_show(
    appointments: int, misses: int, prior_mean: float, *, strength: int = PRIOR_STRENGTH
) -> float:
    return (misses + strength * prior_mean) / (appointments + strength)


def strata(target: Targets, prior: Targets, predictions: dict[Key, Probabilities]) -> list[dict]:
    rows = []
    for label, mask in (("no_history", prior == 0), ("has_history", prior > 0)):
        observed = target[mask]
        count = len(observed)
        misses = int(observed.sum())
        for (group, method, stage), probability in predictions.items():
            rows.append(
                {
                    "history_stratum": label,
                    "rows": count,
                    "share_of_test_rows": count / len(target),
                    "no_shows": misses,
                    "no_show_rate": misses / count if count else None,
                    "group": group,
                    "method": method,
                    "stage": stage,
                    "brier": (
                        float(brier_losses(observed, probability[mask]).mean()) if count else None
                    ),
                }
            )
    return rows


def reproduce_predictions(
    test: list[Example], models: dict[str, dict[str, FittedModel]]
) -> dict[Key, Probabilities]:
    predictions = {
        ("shared", name, "baseline"): np.asarray([getattr(row, name) for row in test])
        for name in BASELINES
    }
    with threadpool_limits(limits=1):
        for group in GROUPS:
            features = feature_rows(test, group)
            for name in PARAMETERS:
                raw, calibrated = models[group][name].predict(features)
                predictions[group, name, "raw"] = raw
                predictions[group, name, "calibrated"] = calibrated
    return predictions


def read_table(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def checked_bundle(work: Path, current: dict) -> dict:
    v1 = json.loads((V1 / "manifest.json").read_text(encoding="utf-8"))
    for name, entry in v1["outputs"].items():
        if digest(V1 / name) != entry["sha256"]:
            raise ValueError(f"Published v1 artifact changed: {name}")
    frozen = json.loads((work / "frozen.json").read_text(encoding="utf-8"))
    for key, value in frozen.items():
        if fingerprint(value) != fingerprint(v1[key]):
            raise ValueError(f"Checkpoint metadata differs from publication-v1: {key}")
    for key in ("config_sha256", "research_lock_lf_sha256", "packages", "python"):
        if fingerprint(current[key]) != fingerprint(v1[key]):
            raise ValueError(f"Current environment or v1 configuration changed: {key}")
    if digest(work / "models.joblib") != v1["checkpoint_sha256"]:
        raise ValueError("Checkpoint does not match publication-v1")
    return v1


def verify_brier(
    metrics: list[dict[str, str]], target: Targets, predictions: dict[Key, Probabilities]
) -> None:
    seen = {(row["group"], row["method"], row["stage"]): float(row["brier"]) for row in metrics}
    if len(seen) != len(metrics) or seen.keys() != predictions.keys():
        raise ValueError("Prediction methods differ from publication-v1")
    for key, probability in predictions.items():
        average = float(brier_losses(target, probability).mean())
        if not isclose(average, seen[key], rel_tol=0, abs_tol=1e-12):
            raise ValueError(f"Brier score differs from publication-v1: {key}")


def run(kaggle: Path, work: Path, output: Path) -> None:
    if output.exists() or output.resolve().is_relative_to(V1.resolve()):
        raise ValueError("Use a fresh follow-up output directory")
    current = provenance()
    v1 = checked_bundle(work, current)
    data = source_rows(kaggle)
    train, test = data["train"], data["test"]
    training_no_shows = sum(row.no_show for row in train)
    prior_mean = training_no_shows / len(train)
    # Load only the trusted local checkpoint after matching its published digest.
    predictions = reproduce_predictions(test, joblib.load(work / "models.joblib"))
    target = np.asarray([row.no_show for row in test], dtype=np.int64)
    metrics = read_table(V1 / "metrics.csv")
    verify_brier(metrics, target, predictions)
    bayes = np.asarray(
        [
            bayesian_no_show(x.features.prior_appointments, x.features.prior_no_shows, prior_mean)
            for x in test
        ]
    )
    predictions[BAYES_KEY] = bayes
    bootstrap = DateBootstrap.build([row.day for row in test])
    losses = brier_losses(target, bayes)
    low, high = bootstrap.interval(losses)
    bayes_metrics = {
        "group": "shared",
        "method": BAYES,
        "stage": "baseline",
        **scores(target, bayes, reliability(target, bayes)),
        "brier_low": low,
        "brier_high": high,
    }
    paired = read_table(V1 / "paired-brier.csv")
    for baseline in BASELINES:
        delta = brier_losses(target, predictions["shared", baseline, "baseline"]) - losses
        low, high = bootstrap.interval(delta)
        paired.append(
            {
                "contrast": "baseline_minus_beta_binomial",
                "group": "shared",
                "method": BAYES,
                "reference": baseline,
                "gain": float(delta.mean()),
                "low": low,
                "high": high,
            }
        )

    prior = np.asarray([row.features.prior_appointments for row in test], dtype=np.int64)
    output.mkdir(parents=True, exist_ok=False)
    (output / ".gitattributes").write_bytes((V1 / ".gitattributes").read_bytes())
    write_csv(output / "metrics.csv", [*metrics, bayes_metrics])
    write_csv(output / "paired-brier.csv", paired)
    write_csv(output / "history-strata.csv", strata(target, prior, predictions))
    write_json(
        output / "manifest.json",
        {
            **current,
            "followup_version": "t-6.04-kaggle-v2",
            "v1_manifest_sha256": digest(V1 / "manifest.json"),
            "v1_protocol_commit": v1["commit"],
            "v1_checkpoint_sha256": v1["checkpoint_sha256"],
            "test_rows_by_date": v1["test_rows_by_date"],
            "bayesian_prior": {
                "strength": PRIOR_STRENGTH,
                "mean": prior_mean,
                "train_rows": len(train),
                "train_no_shows": training_no_shows,
            },
            "history_strata_exploratory": True,
            "outputs": {
                path.name: {"sha256": digest(path), "bytes": path.stat().st_size}
                for path in sorted(output.iterdir())
            },
        },
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kaggle", type=Path)
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    if not args.checkpoint.resolve().is_relative_to(LOCAL.resolve()):
        parser.error("Use the trusted checkpoint in the ignored research artifacts directory")
    run(args.kaggle, args.checkpoint, args.output)


if __name__ == "__main__":
    main()
