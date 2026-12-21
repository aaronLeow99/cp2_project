"""Freeze T-6.04 models on validation, then evaluate that bundle once."""

import argparse
import json
import platform
import subprocess
from collections import Counter
from hashlib import sha256
from importlib.metadata import version
from pathlib import Path

import joblib
import numpy as np
from threadpoolctl import threadpool_limits

from research.pipelines.kaggle_asof import Example, prepare
from research.pipelines.report_asof import KAGGLE_V5_SHA256
from research.pipelines.temporal_split import PARTITIONS, Partition, fingerprint
from research.rq2.evaluation import BINS, BOOTSTRAP_SEED, DRAWS, brier_losses
from research.rq2.models import (
    CALIBRATION_MIN_CLASS,
    CALIBRATION_MIN_ROWS,
    GROUPS,
    PARAMETERS,
    SEED,
    FittedModel,
    calibration_method,
    feature_rows,
    fit_group,
)
from research.rq2.publish import BASELINES, Key, publish

ROOT = Path(__file__).resolve().parents[2]
INPUT_HASHES = {
    "partition_hash": "c874dccc75f595605e995661dbeef7827b926113b780101b6dbc3d9f10e1f9ae",
    "main_features_hash": "e87c39b6b642db633700e93e26da5fa00cab9608415489925293f255fbe87312",
    "supplemental_additions_hash": (
        "7d99b1100be6ca9ba45ad7ac2c68fe1e15a362eb19d6967a948c056cb621235e"
    ),
}
ROW_COUNTS = dict(zip(PARTITIONS, (38_532, 7_465, 2_866, 14_409), strict=True))
CONFIG = {
    "version": "t-6.04-kaggle-v1",
    "seed": SEED,
    "models": PARAMETERS,
    "baseline_methods": BASELINES,
    "calibration_min_rows": CALIBRATION_MIN_ROWS,
    "calibration_min_each_class": CALIBRATION_MIN_CLASS,
    "deployment_candidate_group": "main",
    "candidate_tie_order": tuple(PARAMETERS),
    "ece_bins": BINS,
    "date_bootstrap_draws": DRAWS,
    "date_bootstrap_seed": BOOTSTRAP_SEED,
}


def digest(path: Path) -> str:
    return sha256(path.read_bytes()).hexdigest()


def write_json(path: Path, value: object) -> None:
    with path.open("x", encoding="utf-8", newline="\n") as handle:
        json.dump(value, handle, indent=2, sort_keys=True, allow_nan=False)
        handle.write("\n")


def source_rows(kaggle: Path) -> dict[Partition, list[Example]]:
    raw = kaggle.read_bytes()
    if sha256(raw).hexdigest() != KAGGLE_V5_SHA256:
        raise ValueError("Kaggle source does not match the T-6.02 checksum")
    comparison = prepare(raw)
    report = comparison.report()
    if any(report[key] != expected for key, expected in INPUT_HASHES.items()):
        raise ValueError("T-6.03 feature or membership checksum failed")
    rows = {partition: [] for partition in PARTITIONS}
    for example in comparison.examples:
        rows[example.partition].append(example)
    if {partition: len(group) for partition, group in rows.items()} != ROW_COUNTS:
        raise ValueError("Unexpected fold sizes")
    return rows


def provenance() -> dict:
    paths = ("research/rq2", "research/uv.lock")
    if subprocess.check_output(["git", "status", "--porcelain", "--", *paths], cwd=ROOT):
        raise ValueError("Commit the protocol code and lockfile before running")
    lock = (ROOT / "research/uv.lock").read_bytes().replace(b"\r\n", b"\n")
    return {
        "commit": subprocess.check_output(
            ["git", "rev-parse", "HEAD"], cwd=ROOT, text=True
        ).strip(),
        "kaggle_sha256": KAGGLE_V5_SHA256,
        "input_hashes": INPUT_HASHES,
        "config": CONFIG,
        "config_sha256": fingerprint(CONFIG),
        "research_lock_lf_sha256": sha256(lock).hexdigest(),
        "python": platform.python_version(),
        "platform": platform.platform(),
        "packages": {
            name: version(name)
            for name in (
                "catboost",
                "lightgbm",
                "scikit-learn",
                "numpy",
                "matplotlib",
                "joblib",
                "threadpoolctl",
            )
        },
    }


def freeze(kaggle: Path, work: Path) -> None:
    if work.exists():
        raise ValueError("Use a new local directory for a frozen bundle")
    metadata = provenance()
    rows = source_rows(kaggle)
    validation = rows["validation"]
    validation_days = sorted({row.day.isoformat() for row in validation})
    if len(validation_days) != 1:
        raise ValueError("Validation no longer has one retained date")
    cal_target = np.asarray([row.no_show for row in rows["calibration"]], dtype=np.int64)
    method = calibration_method(cal_target)
    validation_target = np.asarray([row.no_show for row in validation], dtype=np.int64)
    validation_scores, models = {}, {}
    with threadpool_limits(limits=1):
        for group in GROUPS:
            models[group] = fit_group(rows["train"], rows["calibration"], group, method)
            features = feature_rows(validation, group)
            validation_scores[group] = {
                name: float(brier_losses(validation_target, model.predict(features)[1]).mean())
                for name, model in models[group].items()
            }
    winner = min(PARAMETERS, key=validation_scores["main"].__getitem__)
    work.mkdir(parents=True, exist_ok=False)
    checkpoint = work / "models.joblib"
    joblib.dump(models, checkpoint, compress=3)
    write_json(
        work / "frozen.json",
        {
            **metadata,
            "fold_rows": ROW_COUNTS,
            "validation_dates": validation_days,
            "validation_calibrated_brier": validation_scores,
            "deployment_candidate": winner,
            "calibration": method,
            "calibration_class_counts": np.bincount(cal_target).tolist(),
            "checkpoint_sha256": digest(checkpoint),
        },
    )
    print(f"Frozen portable candidate: {winner}; calibration: {method}")


def claim_test(work: Path) -> None:
    try:
        (work / "evaluation.started").touch(exist_ok=False)
    except FileExistsError as exc:
        raise ValueError("This frozen bundle has already entered test evaluation") from exc


def evaluate(kaggle: Path, work: Path, output: Path) -> None:
    if output.exists() or (work / "evaluation.started").exists():
        raise ValueError("Test evaluation or output already exists")
    frozen = json.loads((work / "frozen.json").read_text(encoding="utf-8"))
    for key, value in provenance().items():
        if fingerprint(frozen[key]) != fingerprint(value):
            raise ValueError(f"Frozen metadata changed: {key}")
    checkpoint = work / "models.joblib"
    if digest(checkpoint) != frozen["checkpoint_sha256"]:
        raise ValueError("Local checkpoint checksum failed")
    test = source_rows(kaggle)["test"]
    # Load only the trusted checkpoint produced by the local freeze stage.
    models: dict[str, dict[str, FittedModel]] = joblib.load(checkpoint)
    target = np.asarray([row.no_show for row in test], dtype=np.int64)
    dates = [row.day for row in test]
    if len(set(dates)) != 5:
        raise ValueError("Unexpected test date blocks")
    claim_test(work)
    predictions: dict[Key, np.ndarray] = {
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
        publish(output, target, dates, predictions)
    attributes = output / ".gitattributes"
    attributes.write_bytes(
        b"*.csv text eol=lf\n*.json text eol=lf\n*.svg text eol=lf\n.gitattributes text eol=lf\n"
    )
    write_json(
        output / "manifest.json",
        {
            **frozen,
            "test_rows_by_date": dict(sorted(Counter(day.isoformat() for day in dates).items())),
            "outputs": {
                path.name: {"sha256": digest(path), "bytes": path.stat().st_size}
                for path in sorted(output.iterdir())
            },
        },
    )
    print(f"Published aggregate results in {output}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=("freeze", "evaluate"))
    parser.add_argument("kaggle", type=Path)
    parser.add_argument("work", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    local = (ROOT / "research/artifacts/rq2-local").resolve()
    if not args.work.resolve().is_relative_to(local):
        parser.error(
            "Keep the checkpoint inside the ignored research/artifacts/rq2-local directory"
        )
    if args.stage == "freeze" and args.output is None:
        freeze(args.kaggle, args.work)
    elif args.stage == "evaluate" and args.output is not None:
        evaluate(args.kaggle, args.work, args.output)
    else:
        parser.error("Use --output only with evaluate, where it is required")


if __name__ == "__main__":
    main()
