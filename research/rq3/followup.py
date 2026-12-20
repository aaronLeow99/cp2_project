"""Run the RQ3 baseline follow-up and save reproducible per-seed measurements."""

import argparse
import csv
import json
import platform
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from dataclasses import asdict, replace
from functools import partial
from importlib.metadata import version
from pathlib import Path
from time import perf_counter

from gatherx.ml.grouping import genetic, hill_climb, random_search, snake

from research.rq3.audit import GA
from research.rq3.benchmark import (
    EVALUATION_CAP,
    GENERATION_LIMIT,
    ROOT,
    canonical,
    digest,
    git,
    measure,
    snapshot,
    timed,
    write_json,
)
from research.rq3.cases import ALGORITHM_SEEDS, Case, all_cases, timing_cases

WEIGHTS = (7, 5, 9)
BUDGET = 15_680
BASELINES = ("snake", "random_budget", "hill_climb")
METHODS = (*BASELINES, *GA)
PUBLICATION_V1 = ROOT / "research/artifacts/rq3/publication-v1"
RUNNER_SOURCE = (
    "backend/src/gatherx/ml/grouping.py",
    "research/rq3/followup.py",
    "research/rq3/cases.py",
    "research/rq3/benchmark.py",
    "research/uv.lock",
)


def load_original() -> tuple[dict, dict]:
    manifest = json.loads((PUBLICATION_V1 / "manifest.json").read_bytes())
    raw = (PUBLICATION_V1 / "runs.csv").read_bytes()
    if digest(raw) != manifest["publication"]["files"]["runs.csv"]["sha256"]:
        raise ValueError("The original published runs failed checksum verification")
    by_case = defaultdict(dict)
    for row in csv.DictReader(raw.decode("utf-8").splitlines()):
        if row["method"] not in (*METHODS, "random"):
            continue
        for key in (
            "objective",
            "spread",
            "repeated",
            "seed",
            "evaluations",
            "generations",
        ):
            row[key] = int(row[key]) if row[key] else None
        for key in ("runtime_ms", "win_imbalance"):
            row[key] = float(row[key]) if row[key] else None
        for key in ("teams", "convergence"):
            row[key] = tuple(tuple(item) for item in json.loads(row[key]))
        fields = (
            "method",
            "seed",
            "runtime_ms",
            "objective",
            "spread",
            "repeated",
            "teams",
            "win_imbalance",
            "evaluations",
            "generations",
            "convergence",
        )
        key = row["method"], row["seed"]
        if key in by_case[row["case"]]:
            raise ValueError("Duplicate original run")
        by_case[row["case"]][key] = {
            **{field: row[field] for field in fields},
            "status": None,
            "bound": None,
        }
    return manifest, by_case


def run_case(job: tuple[Case, int, dict]) -> dict:
    case, weight, original = job
    problem = replace(case.problem(), balance_tenths=weight)
    baseline, runtime = timed(lambda: snake(problem))
    rows = [
        {**original["snake", None], "source": "publication-v1"}
        if weight == 7
        else asdict(measure("snake", None, runtime, baseline, problem, evaluations=1))
    ]
    for seed in ALGORITHM_SEEDS:
        for method in GA:
            if weight == 7:
                rows.append({**original[method, seed], "source": "publication-v1"})
                continue
            ga, runtime = timed(
                partial(
                    genetic,
                    problem,
                    seed,
                    snake_seed=method == "ga_snake",
                    evaluation_budget=EVALUATION_CAP,
                    generation_limit=GENERATION_LIMIT,
                )
            )
            rows.append(
                asdict(
                    measure(
                        method,
                        seed,
                        runtime,
                        ga.best,
                        problem,
                        evaluations=ga.evaluations,
                        generations=ga.generations,
                        convergence=ga.convergence,
                    )
                )
            )
        trace: list[tuple[int, int]] = []
        (first, best), runtime = timed(
            partial(random_search, problem, seed, BUDGET, trace=trace)
        )
        if weight == 7:
            for method, actual in (("random", first), ("random_budget", best)):
                saved = original[method, seed]
                if (actual.teams, actual.score.objective) != (
                    saved["teams"],
                    saved["objective"],
                ):
                    raise ValueError(
                        f"Random replay diverged for {case.id}, seed {seed}, {method}"
                    )
            rows.append(
                {
                    **original["random_budget", seed],
                    "convergence": trace,
                    "source": "publication-v1-replayed-trace",
                }
            )
        else:
            rows.append(
                asdict(
                    measure(
                        "random_budget",
                        seed,
                        runtime,
                        best,
                        problem,
                        evaluations=BUDGET,
                        convergence=tuple(trace),
                    )
                )
            )
        local, runtime = timed(
            partial(hill_climb, problem, seed, evaluation_budget=BUDGET)
        )
        rows.append(
            {
                **asdict(
                    measure(
                        "hill_climb",
                        seed,
                        runtime,
                        local.best,
                        problem,
                        evaluations=local.evaluations,
                        convergence=local.convergence,
                    )
                ),
                "restarts": local.restarts,
            }
        )
    for row in rows:
        score = problem.score(row["teams"])
        if (score.objective, score.spread, score.repeated) != (
            row["objective"],
            row["spread"],
            row["repeated"],
        ):
            raise ValueError(
                f"Score did not reproduce for {case.id}, {weight}, {row['method']}"
            )
        if row["method"] == "snake":
            if row["teams"] != baseline.teams or row["evaluations"] != 1:
                raise ValueError(f"Snake result did not reproduce for {case.id}")
        elif (
            row["evaluations"] != BUDGET
            or row["convergence"][-1][1] != row["objective"]
        ):
            raise ValueError(
                f"Budget or final convergence mismatch for {case.id}: {row}"
            )
        row.setdefault("source", "follow-up")
        row.setdefault("restarts", None)
    return {
        "weight": weight,
        "case": case.id,
        "objective_scale": problem.objective_scale,
        "balance_denominator": problem.balance_denominator,
        "pair_count": problem.pair_count,
        "runs": rows,
    }


def run(output: Path, workers: int, sample: bool) -> None:
    if git("status", "--porcelain", "--", *RUNNER_SOURCE):
        raise ValueError(
            "Commit the runner and its scoring code before recording a run"
        )
    source, original = load_original()
    cases = all_cases()
    dataset_hash = digest(canonical([snapshot(case) for case in cases]))
    if dataset_hash != source["dataset_sha256"] or len(original) != len(cases):
        raise ValueError("The regenerated instances do not match version 1")
    if sample:
        cases = timing_cases()
    config = {
        "source_config_sha256": source["config_hash"],
        "balance_weight_tenths": WEIGHTS,
        "algorithm_seeds": ALGORITHM_SEEDS,
        "candidate_budget": BUDGET,
        "ga_candidate_cap": EVALUATION_CAP,
        "ga_generation_limit": GENERATION_LIMIT,
        "hill_climb": {
            "order": "lexicographic cross-team seat pairs",
            "restart": "two distinct uniformly sampled swaps applied in order to the incumbent",
        },
    }
    lock = (ROOT / "research/uv.lock").read_bytes().replace(b"\r\n", b"\n")
    if digest(lock) != source["lock_file_lf_sha256"]:
        raise ValueError("The research lock differs from version 1")
    manifest = {
        "status": "running",
        "sample": sample,
        "case_count": len(cases),
        "code_commit": git("rev-parse", "HEAD"),
        "algorithm_versions": {
            "ga": "ga_v1",
            "random": "random_v1",
            "hill_climb": "hill_climb_v1",
        },
        "dataset_version": source["dataset_version"],
        "dataset_sha256": dataset_hash,
        "config": config,
        "config_sha256": digest(canonical(config)),
        "version_one_runs_sha256": source["publication"]["files"]["runs.csv"]["sha256"],
        "lock_file": "research/uv.lock",
        "lock_file_lf_sha256": digest(lock),
        "environment": {
            "python": platform.python_version(),
            "platform": platform.platform(),
            "processor": platform.processor(),
            "workers": workers,
            "packages": {
                package: version(package)
                for package in ("numpy", "scipy", "matplotlib")
            },
        },
    }
    output.mkdir(parents=True, exist_ok=False)
    write_json(output / "manifest.json", manifest)
    jobs = (
        (case, weight, original[case.id] if weight == 7 else {})
        for weight in WEIGHTS
        for case in cases
    )
    start = perf_counter()
    with (
        ProcessPoolExecutor(workers) as pool,
        (output / "runs.jsonl").open("wb") as results,
    ):
        for index, record in enumerate(pool.map(run_case, jobs, chunksize=2), start=1):
            results.write(canonical(record) + b"\n")
            if index % 30 == 0 or index == len(cases) * len(WEIGHTS):
                results.flush()
                print(
                    f"{index}/{len(cases) * len(WEIGHTS)} case/weight runs", flush=True
                )
    manifest.update(
        status="complete",
        wall_seconds=perf_counter() - start,
        run_count=len(cases)
        * len(WEIGHTS)
        * (1 + (len(METHODS) - 1) * len(ALGORITHM_SEEDS)),
        runs_sha256=digest((output / "runs.jsonl").read_bytes()),
    )
    write_json(output / "manifest.json", manifest)
    print(f"Completed in {manifest['wall_seconds']:.2f} seconds", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--sample", action="store_true")
    args = parser.parse_args()
    run(args.output, args.workers, args.sample)
