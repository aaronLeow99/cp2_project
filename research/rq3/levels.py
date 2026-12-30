"""RQ3 supplementary: team formation from three discrete levels.

Beginner is 1, Intermediate 2 and Advanced 3.

Report-only. It reuses the repository's scoring, snake draft, local search, genetic algorithm and
CP-SAT reference, with the same integer score (0.7 balance, 0.3 repetition) and the same 15,680
evaluations. Run from the repository root with the research environment:

    PYTHONPATH=<repo>;<repo>/backend/src python -m research.rq3.levels OUTPUT --workers 4
"""

import argparse
import csv
import platform
from concurrent.futures import ProcessPoolExecutor
from importlib.metadata import version
from itertools import combinations, product
from pathlib import Path
from random import Random
from statistics import median
from time import perf_counter

from gatherx.ml.grouping import Problem, genetic, hill_climb, random_search, snake
from research.rq3.benchmark import ROOT, canonical, digest, git, write_json
from research.rq3.exact import EXACT_MAX_PLAYERS, SOLVER_SEED, SOLVER_TIMEOUT_SECONDS, solve

SIZES = ((4, 2), (6, 2), (8, 2), (10, 2), (12, 3), (14, 3), (16, 4), (20, 4), (24, 4), (30, 5))
# Shares of Beginner, Intermediate and Advanced among the members.
MIXES = {
    "even": (1 / 3, 1 / 3, 1 / 3),
    "mostly_beginner": (0.6, 0.3, 0.1),
    "two_poles": (0.45, 0.1, 0.45),
}
DENSITIES = (0, 25, 60)
CASE_SEEDS = (2001, 2002, 2003, 2004)
SEEDS = (11, 23, 42, 71, 101)
BUDGET = 15_680
GA_EVALUATION_CAP = 16_000
GA_GENERATION_LIMIT = 200
VERSION = "levels-v1"
SOURCES = (
    "backend/src/gatherx/ml/grouping.py",
    "research/rq3/levels.py",
    "research/rq3/exact.py",
    "research/uv.lock",
)


def build(n, k, mix, density, seed):
    rng = Random(f"rq3-levels-v1/{n}/{k}/{mix}/{density}/{seed}")
    levels = tuple(rng.choices((1, 2, 3), weights=MIXES[mix], k=n))
    pairs = list(combinations(range(n), 2))
    history = frozenset(rng.sample(pairs, round(len(pairs) * density / 100)))
    return Problem(levels, k, history)


def run(job):
    n, k, mix, density, seed = job
    problem = build(*job)
    scale = problem.objective_scale
    case = f"n{n:02d}-k{k}-{mix}-d{density:02d}-s{seed}"

    def row(method, algorithm_seed, result, ms, evaluations, status=""):
        s = result.score
        return dict(
            case=case,
            players=n,
            teams=k,
            mix=mix,
            density=density,
            case_seed=seed,
            method=method,
            seed=algorithm_seed,
            f=s.objective / scale,
            b_norm=s.spread / problem.balance_denominator,
            r_norm=s.repeated / max(1, problem.pair_count),
            runtime_ms=ms,
            evaluations=evaluations,
            status=status,
        )

    out = []
    t = perf_counter()
    base = snake(problem)
    out.append(row("snake", "", base, (perf_counter() - t) * 1e3, 1))
    for s in SEEDS:
        t = perf_counter()
        first, best = random_search(problem, s, BUDGET)
        out.append(row("random_budget", s, best, (perf_counter() - t) * 1e3, BUDGET))
        out.append(row("random", s, first, "", 1))
        t = perf_counter()
        local = hill_climb(problem, s, evaluation_budget=BUDGET)
        out.append(
            row("local_search", s, local.best, (perf_counter() - t) * 1e3, local.evaluations)
        )
        t = perf_counter()
        ga = genetic(
            problem,
            s,
            snake_seed=True,
            evaluation_budget=GA_EVALUATION_CAP,
            generation_limit=GA_GENERATION_LIMIT,
        )
        out.append(row("ga_snake", s, ga.best, (perf_counter() - t) * 1e3, ga.evaluations))
    if n <= EXACT_MAX_PLAYERS:
        t = perf_counter()
        ref = solve(problem)
        if ref.solution is not None:
            out.append(row("cp_sat", "", ref.solution, (perf_counter() - t) * 1e3, "", ref.status))
    return out


def all_jobs():
    return [(n, k, m, d, s) for (n, k), m, d, s in product(SIZES, MIXES, DENSITIES, CASE_SEEDS)]


def summarize(rows):
    """Compare each case once: the median F of the five algorithm seeds."""
    cases = {}
    for row in rows:
        cases.setdefault(row["case"], {}).setdefault(row["method"], []).append(row["f"])
    optimal = {row["case"]: row["f"] for row in rows if row["status"] == "OPTIMAL"}
    summary = {}
    for method in ("snake", "random", "random_budget", "ga_snake", "local_search"):
        middle = {case: median(values[method]) for case, values in cases.items()}
        pairs = [(value, cases[case]["snake"][0]) for case, value in middle.items()]
        summary[method] = {
            "median_f": median(middle.values()),
            "better_than_snake": sum(value < base for value, base in pairs),
            "same_as_snake": sum(value == base for value, base in pairs),
            "worse_than_snake": sum(value > base for value, base in pairs),
            "optimum_reached": sum(middle[case] == best for case, best in optimal.items()),
        }
    return {"cases": len(cases), "cases_with_certified_optimum": len(optimal), "methods": summary}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    parser.add_argument("--workers", type=int, default=2)
    args = parser.parse_args()
    if git("status", "--porcelain", "--", *SOURCES):
        raise SystemExit("Commit the runner and its scoring code before recording a run")
    args.output.mkdir(parents=True, exist_ok=False)
    config = {
        "sizes": SIZES,
        "mixes": MIXES,
        "densities_pct": DENSITIES,
        "case_seeds": CASE_SEEDS,
        "algorithm_seeds": SEEDS,
        "candidate_budget": BUDGET,
        "ga_candidate_cap": GA_EVALUATION_CAP,
        "ga_generation_limit": GA_GENERATION_LIMIT,
        "cp_sat": {
            "max_players": EXACT_MAX_PLAYERS,
            "seed": SOLVER_SEED,
            "timeout_seconds": SOLVER_TIMEOUT_SECONDS,
        },
    }
    jobs = all_jobs()
    rows = []
    start = perf_counter()
    with ProcessPoolExecutor(args.workers) as pool:
        for i, part in enumerate(pool.map(run, jobs, chunksize=2), 1):
            rows += part
            if i % 40 == 0:
                print(i, len(jobs), flush=True)
    wall_seconds = perf_counter() - start
    # The checksums below hold for LF line ends.
    (args.output / ".gitattributes").write_bytes(b"* text eol=lf\n")
    with (args.output / "runs.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)
    summary = summarize(rows)
    write_json(
        args.output / "manifest.json",
        {
            "version": VERSION,
            "code_commit": git("rev-parse", "HEAD"),
            "config": config,
            "config_sha256": digest(canonical(config)),
            "lock_file": "research/uv.lock",
            "lock_file_lf_sha256": digest(
                (ROOT / "research/uv.lock").read_bytes().replace(b"\r\n", b"\n")
            ),
            "environment": {
                "python": platform.python_version(),
                "platform": platform.platform(),
                "processor": platform.processor(),
                "workers": args.workers,
                "packages": {"ortools": version("ortools")},
            },
            "wall_seconds": wall_seconds,
            "run_count": len(rows),
            "runs_sha256": digest((args.output / "runs.csv").read_bytes()),
            "summary": summary,
        },
    )
    print(summary)


if __name__ == "__main__":
    main()
