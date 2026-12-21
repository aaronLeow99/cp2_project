"""Measure snake-start local search on the prespecified RQ3 timing subset."""

import json
import platform
from collections import defaultdict
from statistics import median, quantiles
from time import perf_counter

from gatherx.ml.grouping import hill_climb
from research.rq3.cases import ALGORITHM_SEEDS, timing_cases
from research.rq3.followup import BUDGET

REPEATS = 3
TARGET_MS = 2_000


def summarize(samples: list[float]) -> dict[str, float | int]:
    return {
        "runs": len(samples),
        "median_ms": round(median(samples), 3),
        "p95_ms": round(quantiles(samples, n=100, method="inclusive")[94], 3),
        "within_2s": sum(sample <= TARGET_MS for sample in samples),
    }


def main() -> None:
    cases = timing_cases()
    problems = {case.id: case.problem() for case in cases}
    hill_climb(problems[cases[-1].id], ALGORITHM_SEEDS[0], evaluation_budget=BUDGET)
    elapsed_by_size = defaultdict(list)
    all_elapsed = []
    for _ in range(REPEATS):
        for case in cases:
            problem = problems[case.id]
            for seed in ALGORITHM_SEEDS:
                start = perf_counter()
                result = hill_climb(problem, seed, evaluation_budget=BUDGET)
                elapsed_ms = (perf_counter() - start) * 1_000
                if result.evaluations != BUDGET or result.best.score != problem.score(
                    result.best.teams
                ):
                    raise RuntimeError(f"Invalid result for {case.id}, seed {seed}")
                elapsed_by_size[case.n].append(elapsed_ms)
                all_elapsed.append(elapsed_ms)
    print(
        json.dumps(
            {
                "python": platform.python_version(),
                "platform": platform.platform(),
                "processor": platform.processor(),
                "cases": [case.id for case in cases],
                "seeds": ALGORITHM_SEEDS,
                "repeats": REPEATS,
                "budget": BUDGET,
                "overall": summarize(all_elapsed),
                "by_size": {size: summarize(samples) for size, samples in elapsed_by_size.items()},
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
