"""Run the RQ3 timing sample or the frozen synthetic benchmark."""

import argparse
import csv
import hashlib
import json
import os
import platform
import re
import subprocess
from collections.abc import Callable
from concurrent.futures import ProcessPoolExecutor
from dataclasses import asdict, dataclass
from importlib.metadata import version
from pathlib import Path
from time import perf_counter

from openskill.models import PlackettLuce

from gatherx.ml.grouping import Grouping, Problem, genetic, random_search, snake
from research.rq3.cases import (
    ALGORITHM_SEEDS,
    CASE_SEEDS,
    PAIR_DENSITIES,
    RATING_REGIMES,
    SAMPLE_KEYS,
    SIZES,
    Case,
    all_cases,
    timing_cases,
)
from research.rq3.exact import EXACT_MAX_PLAYERS, SOLVER_SEED, SOLVER_TIMEOUT_SECONDS, solve

ROOT = Path(__file__).resolve().parents[2]
EVALUATION_CAP = 16_000
GENERATION_LIMIT = 200


@dataclass(frozen=True, slots=True)
class Measurement:
    method: str
    seed: int | None
    runtime_ms: float
    objective: int | None
    spread: int | None
    repeated: int | None
    teams: tuple[tuple[int, ...], ...] | None
    win_imbalance: float | None
    evaluations: int | None = None
    generations: int | None = None
    convergence: tuple[tuple[int, int], ...] = ()
    status: str | None = None
    bound: int | None = None


def timed[T](call: Callable[[], T]) -> tuple[T, float]:
    start = perf_counter()
    value = call()
    return value, (perf_counter() - start) * 1_000


def measure(
    method: str,
    seed: int | None,
    elapsed: float,
    grouping: Grouping,
    problem: Problem,
    *,
    evaluations: int | None = None,
    generations: int | None = None,
    convergence: tuple[tuple[int, int], ...] = (),
    status: str | None = None,
    bound: int | None = None,
) -> Measurement:
    imbalance = None
    if problem.team_count == 2:
        model = PlackettLuce()
        teams = [
            [model.rating(mu=problem.ratings[i] / 100, sigma=8.33) for i in team]
            for team in grouping.teams
        ]
        imbalance = abs(model.predict_win(teams)[0] - 0.5)
    score = grouping.score
    return Measurement(
        method,
        seed,
        elapsed,
        score.objective,
        score.spread,
        score.repeated,
        grouping.teams,
        imbalance,
        evaluations,
        generations,
        convergence,
        status,
        bound,
    )


def run_case(case: Case) -> dict:
    problem = case.problem()
    baseline, runtime = timed(lambda: snake(problem))
    rows = [measure("snake", None, runtime, baseline, problem, evaluations=1)]
    for seed in ALGORITHM_SEEDS:
        evaluations = []
        for method, seeded in (("ga_snake", True), ("ga_unseeded", False)):
            ga, runtime = timed(
                lambda: genetic(
                    problem,
                    seed,
                    snake_seed=seeded,
                    evaluation_budget=EVALUATION_CAP,
                    generation_limit=GENERATION_LIMIT,
                )
            )
            evaluations.append(ga.evaluations)
            rows.append(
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
        if evaluations[0] != evaluations[1]:
            raise RuntimeError("The GA variants consumed different evaluation budgets")
        first, runtime = timed(lambda: random_search(problem, seed, 1)[0])
        rows.append(measure("random", seed, runtime, first, problem, evaluations=1))
        (same_first, random_best), runtime = timed(
            lambda: random_search(problem, seed, evaluations[0])
        )
        if first != same_first:
            raise RuntimeError("Random search did not reuse the starting draw")
        rows.append(
            measure(
                "random_budget", seed, runtime, random_best, problem, evaluations=evaluations[0]
            )
        )
    if case.n <= EXACT_MAX_PLAYERS:
        reference, runtime = timed(lambda: solve(problem))
        if reference.solution:
            rows.append(
                measure(
                    "cp_sat",
                    SOLVER_SEED,
                    runtime,
                    reference.solution,
                    problem,
                    status=reference.status,
                    bound=reference.bound,
                )
            )
        else:
            rows.append(
                Measurement(
                    "cp_sat",
                    SOLVER_SEED,
                    runtime,
                    None,
                    None,
                    None,
                    None,
                    None,
                    status=reference.status,
                    bound=reference.bound,
                )
            )
    return {
        "case": case.id,
        "objective_scale": problem.objective_scale,
        "balance_denominator": problem.balance_denominator,
        "pair_count": problem.pair_count,
        "runs": [asdict(row) for row in rows],
    }


def snapshot(case: Case) -> dict:
    problem = case.problem()
    return {
        **asdict(case),
        "case": case.id,
        "ratings": problem.ratings,
        "team_sizes": problem.sizes,
        "prior_pairs": sorted(problem.teammate_pairs),
        "realized_density": len(problem.teammate_pairs) / (case.n * (case.n - 1) / 2),
    }


def canonical(value: object) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")


def digest(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def git(*args: str) -> str:
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()


def manifest(cases: list[Case], workers: int, mode: str) -> dict:
    inputs = [snapshot(case) for case in cases]
    config = {
        "sizes": SIZES,
        "regimes": RATING_REGIMES,
        "densities": PAIR_DENSITIES,
        "case_seeds": CASE_SEEDS,
        "sample_keys": SAMPLE_KEYS,
        "seeds": ALGORITHM_SEEDS,
        "evaluation_cap": EVALUATION_CAP,
        "generation_cap": GENERATION_LIMIT,
        "population": 80,
        "elitism": 2,
        "tournament": 3,
        "crossover_rate": 0.9,
        "mutation_rate": 0.15,
        "weights": [0.7, 0.3],
        "rating_ticks_per_unit": 100,
        "cp_sat": {
            "max_players": EXACT_MAX_PLAYERS,
            "timeout_seconds": SOLVER_TIMEOUT_SECONDS,
            "threads": 1,
            "seed": SOLVER_SEED,
        },
        "statistics": {"bootstrap_samples": 10_000, "permutations": 9_999, "seed": 42},
        "win_model": {"name": "PlackettLuce", "sigma": 8.33},
    }
    files = ("backend/src/gatherx/ml/grouping.py", "research/rq3", "research/uv.lock")
    if git("status", "--porcelain", "--", *files):
        raise RuntimeError("Commit the grouping code, benchmark and lock before an official run")
    package_versions = {
        package: version(package)
        for package in ("ortools", "openskill", "numpy", "scipy", "matplotlib")
    }
    return {
        "experiment_id": "rq3_grouping_v1",
        "protocol_version": "1.0",
        "mode": mode,
        "algorithm_version": "ga_v1",
        "dataset_version": "rq3_synthetic_v1",
        "badge_catalog_version": "badges_v1",
        "code_commit": git("rev-parse", "HEAD"),
        "config": config,
        "config_hash": digest(canonical(config)),
        "dataset_sha256": digest(canonical(inputs)),
        "lock_sha256": digest((ROOT / "research/uv.lock").read_bytes()),
        "case_count": len(cases),
        "environment": {
            "python": platform.python_version(),
            "platform": platform.platform(),
            "processor": platform.processor(),
            "logical_cpus": os.cpu_count(),
            "workers": workers,
            "packages": package_versions,
        },
    }


def write_json(path: Path, value: object) -> None:
    path.write_text(json.dumps(value, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def write_timings(path: Path, results: list[dict]) -> None:
    with path.open("w", encoding="utf-8", newline="") as output:
        writer = csv.writer(output)
        writer.writerow(["case", "method", "seed", "runtime_ms", "evaluations", "status"])
        for result in results:
            writer.writerows(
                [
                    result["case"],
                    row["method"],
                    row["seed"],
                    f"{row['runtime_ms']:.3f}",
                    row["evaluations"],
                    row["status"],
                ]
                for row in result["runs"]
            )


def run(mode: str, name: str, workers: int) -> Path:
    cases = timing_cases() if mode == "sample" else all_cases()
    if mode == "sample" and workers != 1:
        raise ValueError("The timing sample must run without concurrent cases")
    if not 1 <= workers <= 4 or not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,47}", name):
        raise ValueError("Use at most four workers and a lowercase artifact folder name")
    info = manifest(cases, workers, mode)
    directory = ROOT / "research/artifacts/rq3" / name
    directory.mkdir(parents=True, exist_ok=False)
    write_json(directory / "cases.json", [snapshot(case) for case in cases])
    write_json(directory / "manifest.json", {**info, "status": "running"})

    start = perf_counter()
    with (
        ProcessPoolExecutor(max_workers=workers) as pool,
        (directory / "runs.jsonl").open("w", encoding="utf-8") as log,
    ):
        results = []
        for result in pool.map(run_case, cases):
            log.write(canonical(result).decode("utf-8") + "\n")
            log.flush()
            results.append(result)
            print(f"{len(results)}/{len(cases)} {result['case']}", flush=True)
    wall_seconds = perf_counter() - start
    write_timings(directory / "timings.csv", results)
    measured = {
        **info,
        "benchmark_wall_seconds": wall_seconds,
        "run_count": sum(len(item["runs"]) for item in results),
        "runs_sha256": digest((directory / "runs.jsonl").read_bytes()),
    }
    write_json(directory / "manifest.json", {**measured, "status": "measured"})
    if mode == "full":
        from research.rq3.report import export

        export(directory, cases, results)
    write_json(directory / "manifest.json", {**measured, "status": "complete"})
    print(f"{mode} benchmark took {wall_seconds:.3f} wall seconds", flush=True)
    return directory


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("sample", "full"))
    parser.add_argument("run_name")
    parser.add_argument("--workers", type=int, default=1)
    args = parser.parse_args()
    run(args.mode, args.run_name, args.workers)


if __name__ == "__main__":
    main()
