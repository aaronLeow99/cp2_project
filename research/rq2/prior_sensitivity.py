"""Evaluate the two fixed alternative strengths around the published prior."""

import argparse
import json
from collections import Counter
from math import isclose
from pathlib import Path

import numpy as np

from research.rq2.evaluation import DateBootstrap, brier_losses, reliability, scores
from research.rq2.followup import BAYES, PRIOR_STRENGTH, bayesian_no_show, read_table, strata
from research.rq2.publish import BASELINES, write_csv
from research.rq2.run import ROOT, digest, provenance, source_rows, write_json

RELEASE = ROOT / "research/artifacts/rq2/publication-v2"
STRENGTHS = (5, PRIOR_STRENGTH, 20)


def verify_primary(rows: list[dict], published: list[dict[str, str]]) -> None:
    """Reject an appendix if the unchanged primary strength no longer matches v2."""
    if len(rows) != len(published):
        raise ValueError("The primary comparison set differs from publication-v2")
    for actual, expected in zip(rows, published, strict=True):
        for key, value in expected.items():
            observed = actual.get(key)
            matches = (
                isclose(observed, float(value), abs_tol=1e-12, rel_tol=0)
                if isinstance(observed, (float, int))
                else observed == value
            )
            if not matches:
                raise ValueError(f"Strength 10 differs from publication-v2: {key}")


def run(kaggle: Path, output: Path) -> None:
    if output.exists():
        raise ValueError("Use a fresh appendix directory")
    if any(
        output.resolve().is_relative_to((RELEASE.parent / name).resolve())
        for name in ("publication-v1", "publication-v2")
    ):
        raise ValueError("Keep the appendix separate from the published primary evidence")
    current = provenance()
    published = json.loads((RELEASE / "manifest.json").read_text(encoding="utf-8"))
    for name, info in published["outputs"].items():
        if digest(RELEASE / name) != info["sha256"]:
            raise ValueError(f"publication-v2 artifact changed: {name}")
    source = source_rows(kaggle)
    train, test = source["train"], source["test"]
    counts = Counter(x.day.isoformat() for x in test)
    training_no_shows = sum(x.no_show for x in train)
    prior_mean = training_no_shows / len(train)
    if counts != published["test_rows_by_date"] or published["bayesian_prior"] != {
        "strength": PRIOR_STRENGTH,
        "mean": prior_mean,
        "train_rows": len(train),
        "train_no_shows": training_no_shows,
    }:
        raise ValueError("Test dates or training prior differ from publication-v2")

    target = np.asarray([x.no_show for x in test], dtype=np.int64)
    prior = np.asarray([x.features.prior_appointments for x in test], dtype=np.int64)
    bootstrap = DateBootstrap.build([x.day for x in test])
    baselines = {
        name: brier_losses(target, np.asarray([getattr(x, name) for x in test]))
        for name in BASELINES
    }
    metrics, paired, groups = [], [], []
    for strength in STRENGTHS:
        key = {"group": "shared", "method": BAYES, "stage": "baseline"}
        probability = np.asarray(
            [
                bayesian_no_show(
                    x.features.prior_appointments,
                    x.features.prior_no_shows,
                    prior_mean,
                    strength=strength,
                )
                for x in test
            ]
        )
        losses = brier_losses(target, probability)
        low, high = bootstrap.interval(losses)
        metric = {
            **key,
            **scores(target, probability, reliability(target, probability)),
            "brier_low": low,
            "brier_high": high,
        }
        differences = []
        for name, baseline in baselines.items():
            difference = baseline - losses
            low, high = bootstrap.interval(difference)
            differences.append(
                {
                    "contrast": "baseline_minus_beta_binomial",
                    "group": "shared",
                    "method": BAYES,
                    "reference": name,
                    "gain": float(difference.mean()),
                    "low": low,
                    "high": high,
                }
            )
        if strength == PRIOR_STRENGTH:
            verify_primary(
                [metric], [x for x in read_table(RELEASE / "metrics.csv") if x["method"] == BAYES]
            )
            verify_primary(
                differences,
                [x for x in read_table(RELEASE / "paired-brier.csv") if x["method"] == BAYES],
            )
        metrics.append({"strength": strength, **metric})
        paired.extend({"strength": strength, **row} for row in differences)
        groups.extend(
            {"strength": strength, **row}
            for row in strata(target, prior, {("shared", BAYES, "baseline"): probability})
        )

    output.mkdir(parents=True, exist_ok=False)
    (output / ".gitattributes").write_bytes((RELEASE / ".gitattributes").read_bytes())
    write_csv(output / "metrics.csv", metrics)
    write_csv(output / "paired-brier.csv", paired)
    write_csv(output / "history-strata.csv", groups)
    write_json(
        output / "manifest.json",
        {
            **current,
            "appendix_version": "t-6.04-kaggle-prior-sensitivity-v1",
            "strengths": STRENGTHS,
            "primary_strength": PRIOR_STRENGTH,
            "published_v2_manifest_sha256": digest(RELEASE / "manifest.json"),
            "bayesian_prior": published["bayesian_prior"],
            "test_rows_by_date": dict(sorted(counts.items())),
            "history_strata_exploratory": True,
            "outputs": {
                path.name: {"sha256": digest(path), "bytes": path.stat().st_size}
                for path in sorted(output.iterdir())
            },
        },
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kaggle", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    run(args.kaggle, args.output)
