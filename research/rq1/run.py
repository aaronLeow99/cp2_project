"""Freeze the T-6.08 normalisation rules on validation, then evaluate the test fold once.

    python -m research.rq1.run freeze --freeze-dir research/artifacts/rq1/freeze-v1
    python -m research.rq1.run evaluate --freeze-dir research/artifacts/rq1/freeze-v1 \
        --work research/artifacts/rq1-local/replay-v1 --output research/artifacts/rq1/replay-v1

Run with PYTHONPATH containing the repository root and backend/src. Both stages refuse to run
while the protocol code has uncommitted changes. `evaluate` refuses to run twice for one `--work`.
"""

import argparse
import json
import platform
import subprocess
from hashlib import sha256
from importlib.metadata import version
from pathlib import Path

from research.pipelines.temporal_split import fingerprint
from research.rq1 import config as cfg
from research.rq1.evaluate import Prepared, prepare, records, select_rules, support
from research.rq1.publish import publish
from research.rq1.signals import Rules

ROOT = Path(__file__).resolve().parents[2]
CODE = (
    *sorted(
        str(p.relative_to(ROOT)).replace("\\", "/") for p in (ROOT / "research/rq1").glob("*.py")
    ),
    "backend/src/gatherx/ml/recommend/ranker.py",
    "backend/src/gatherx/ml/recommend/chronological.py",
    "backend/src/gatherx/ml/recommend/weighted.py",
    "backend/src/gatherx/ml/recommend/popularity.py",
    "research/pipelines/temporal_split.py",
    "research/uv.lock",
)
EOL = b"*.csv text eol=lf\n*.json text eol=lf\n.gitattributes text eol=lf\n"


def digest(path: Path) -> str:
    return sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def write_json(path: Path, value: object) -> None:
    with path.open("x", encoding="utf-8", newline="\n") as handle:
        json.dump(value, handle, indent=2, sort_keys=True, allow_nan=False)
        handle.write("\n")


def protocol() -> dict[str, object]:
    return {
        "version": cfg.PROTOCOL_VERSION,
        "seeds": cfg.SEEDS,
        "k": cfg.K,
        "label_window_hours": cfg.LABEL_WINDOW.total_seconds() / 3600,
        "candidate_cap": cfg.CANDIDATE_CAP,
        "request_days": cfg.REQUEST_DAYS,
        "fold_percent": cfg.FOLD_PCT,
        "warmup_days": cfg.WARMUP_DAYS,
        "follow_up_days": cfg.FOLLOW_UP_DAYS,
        "bootstrap_draws": cfg.BOOTSTRAP_DRAWS,
        "bootstrap_seed": cfg.BOOTSTRAP_SEED,
        "rule_grid": {
            "distance_scale_km": cfg.DISTANCE_SCALES_KM,
            "social_saturation": cfg.SOCIAL_SATURATIONS,
            "urgency_hours": cfg.URGENCY_HOURS,
        },
        "simulator": cfg.sim_config_dict(cfg.SimConfig()),
    }


def provenance() -> dict[str, object]:
    if subprocess.check_output(["git", "status", "--porcelain", "--", *CODE], cwd=ROOT):
        raise ValueError("Commit the protocol code and lockfile before running")
    return {
        "commit": subprocess.check_output(
            ["git", "rev-parse", "HEAD"], cwd=ROOT, text=True
        ).strip(),
        "code_sha256": {path: digest(ROOT / path) for path in CODE},
        "protocol": protocol(),
        "protocol_sha256": fingerprint(protocol()),
        "python": platform.python_version(),
        "platform": platform.platform(),
        "packages": {name: version(name) for name in ("numpy",)},
    }


def freeze(freeze_dir: Path) -> None:
    metadata = provenance()
    runs: list[Prepared] = [prepare(seed) for seed in cfg.SEEDS]
    rules, table = select_rules(runs)
    freeze_dir.mkdir(parents=True, exist_ok=False)
    write_json(
        freeze_dir / "freeze.json",
        {
            **metadata,
            "seeds": {
                str(run.seed): {
                    "observed_sha256": run.observed_sha256,
                    "snapshots_sha256": run.snapshots_sha256,
                    "development": support(run, "development"),
                    "validation": support(run, "validation"),
                }
                for run in runs
            },
            "selection": (
                "highest pooled validation mean NDCG@10 of weighted relevance; ties keep grid order"
            ),
            "rule_table": table,
            "selected_rules": rules.as_dict(),
        },
    )
    (freeze_dir / ".gitattributes").write_bytes(EOL)
    print(f"Selected rules: {rules}")


def evaluate(freeze_dir: Path, work: Path, output: Path) -> None:
    if output.exists() or (work / "evaluation.started").exists():
        raise ValueError("Test evaluation or output already exists")
    frozen = json.loads((freeze_dir / "freeze.json").read_text(encoding="utf-8"))
    now = provenance()
    for key in ("code_sha256", "protocol_sha256"):
        if fingerprint(frozen[key]) != fingerprint(now[key]):
            raise ValueError(f"Frozen metadata changed: {key}")
    rules = Rules(**frozen["selected_rules"])
    work.mkdir(parents=True, exist_ok=True)
    runs = []
    for seed in cfg.SEEDS:
        run = prepare(seed)
        expected = frozen["seeds"][str(seed)]
        if (run.observed_sha256, run.snapshots_sha256) != (
            expected["observed_sha256"],
            expected["snapshots_sha256"],
        ):
            raise ValueError(f"Seed {seed} no longer reproduces the frozen data")
        runs.append(run)
    (work / "evaluation.started").touch(exist_ok=False)
    by_seed = {run.seed: records(run, "test", rules) for run in runs}
    supports = {run.seed: support(run, "test") for run in runs}
    totals = {
        key: sum(row[key] for row in supports.values())
        for key in supports[cfg.SEEDS[0]]
        if not key.startswith("candidates_")
    }
    supports_all = {**supports, "pooled": totals}  # type: ignore[dict-item]
    users = {run.seed: [u.id for u in run.observed.users] for run in runs}
    names = {
        category: cfg.CATEGORIES[index]
        for run in runs
        for index, category in enumerate(run.observed.categories)
    }
    publish(output, by_seed, users, supports_all, names)  # type: ignore[arg-type]
    (output / ".gitattributes").write_bytes(EOL)
    write_json(
        output / "manifest.json",
        {
            **frozen,
            "evaluation_commit": now["commit"],
            "outputs": {
                path.name: {"sha256": digest(path), "bytes": path.stat().st_size}
                for path in sorted(output.iterdir())
                if path.name != ".gitattributes"
            },
        },
    )
    print(f"Published aggregate results in {output}")


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    parser.add_argument("stage", choices=("freeze", "evaluate"))
    parser.add_argument("--freeze-dir", type=Path, required=True)
    parser.add_argument("--work", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.stage == "freeze":
        freeze(args.freeze_dir)
    elif args.work and args.output:
        evaluate(args.freeze_dir, args.work, args.output)
    else:
        parser.error("evaluate needs --work and --output")


if __name__ == "__main__":
    main()
