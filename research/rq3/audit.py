"""Evaluation accounting and gaps to certified optima from saved RQ3 runs."""

from collections import Counter, defaultdict

import numpy as np

from research.rq3.cases import Case

GA = ("ga_snake", "ga_unseeded")
METHODS = ("random", "snake", *GA, "random_budget", "cp_sat")


def stop_reason(row: dict, evaluation_cap: int, generation_cap: int) -> str:
    method = row["method"]
    if method == "random_budget" or (method in GA and row["evaluations"] == evaluation_cap):
        return "evaluation_cap"
    if method in GA and row["generations"] == generation_cap:
        return "generation_cap"
    return "other"


def budget_summary(results: list[dict], evaluation_cap: int, generation_cap: int) -> list[dict]:
    counts: defaultdict[str, Counter[int | None]] = defaultdict(Counter)
    stops: defaultdict[str, Counter[str]] = defaultdict(Counter)
    for result in results:
        ga_evaluations = {
            (row["method"], row["seed"]): row["evaluations"]
            for row in result["runs"]
            if row["method"] in GA
        }
        for row in result["runs"]:
            method = row["method"]
            if method == "random_budget" and any(
                ga_evaluations[variant, row["seed"]] != row["evaluations"] for variant in GA
            ):
                raise RuntimeError(f"Unmatched random search budget in {result['case']}")
            counts[method][row["evaluations"]] += 1
            stops[method][stop_reason(row, evaluation_cap, generation_cap)] += 1
    return [
        {
            "method": method,
            "runs": counts[method].total(),
            "candidate_evaluations_histogram": ";".join(
                f"{count if count is not None else 'unlogged'}:{frequency}"
                for count, frequency in counts[method].items()
            ),
            "additional_setup_objective_calls_per_run": 1
            if method in GA
            else (None if method == "cp_sat" else 0),
            "evaluation_cap_stops": stops[method]["evaluation_cap"],
            "generation_cap_stops": stops[method]["generation_cap"],
            "other_stops": stops[method]["other"],
        }
        for method in METHODS
    ]


def representative(runs: list[dict]) -> dict:
    """Use the middle objective, breaking equal objectives by algorithm seed."""
    return sorted(runs, key=lambda row: (row["objective"], row["seed"]))[len(runs) // 2]


def exact_gaps(results: list[dict], cases: list[Case]) -> list[dict]:
    gaps = []
    for result, case in zip(results, cases, strict=True):
        ref = next(
            (
                row
                for row in result["runs"]
                if row["method"] == "cp_sat" and row["status"] == "OPTIMAL"
            ),
            None,
        )
        if ref is None:
            continue
        optimum, scale = ref["objective"], result["objective_scale"]
        for method in GA:
            runs = [row for row in result["runs"] if row["method"] == method]
            middle = representative(runs)
            for level, row in [*(("seed", run) for run in runs), ("instance_median", middle)]:
                gap = row["objective"] - optimum
                if gap < 0:
                    raise RuntimeError(f"GA beat a certified optimum in {case.id}")
                gaps.append(
                    {
                        "case": case.id,
                        "players": case.n,
                        "teams": case.k,
                        "method": method,
                        "level": level,
                        "seed": row["seed"],
                        "optimal_f": optimum / scale,
                        "ga_f": row["objective"] / scale,
                        "optimal_hit": gap == 0,
                        "absolute_gap": gap / scale,
                        "relative_gap_pct": 100 * gap / optimum if optimum else None,
                    }
                )
    return gaps


def distribution(values: list[float], prefix: str) -> dict:
    percentiles = np.percentile(values, [0, 25, 50, 75, 95, 100]) if values else [None] * 6
    return dict(
        zip(
            (f"{prefix}_{p}" for p in ("min", "q1", "median", "q3", "p95", "max")),
            percentiles,
            strict=True,
        )
    )


def summarize_gaps(gaps: list[dict]) -> list[dict]:
    grouped = defaultdict(list)
    for row in gaps:
        seed = row["seed"] if row["level"] == "seed" else None
        for scope, subgroup in (("all", ""), (str(row["players"]), row["teams"])):
            key = scope, subgroup, row["method"], row["level"]
            grouped[(*key, seed)].append(row)
            if seed is not None:
                grouped[(*key, "all_seeds")].append(row)
    summary = []
    for (players, teams, method, level, seed), rows in grouped.items():
        misses = [row for row in rows if not row["optimal_hit"]]
        relative = [
            row["relative_gap_pct"] for row in misses if row["relative_gap_pct"] is not None
        ]
        summary.append(
            {
                "players": players,
                "teams": teams,
                "method": method,
                "level": level,
                "seed": seed,
                "certified_optimal_cases": len({row["case"] for row in rows}),
                "units": len(rows),
                "optimal_hits": len(rows) - len(misses),
                "optimal_pct": 100 * (len(rows) - len(misses)) / len(rows),
                "misses": len(misses),
                "relative_defined": len(relative),
                "relative_undefined_zero_optimum": len(misses) - len(relative),
                **distribution([row["absolute_gap"] for row in misses], "absolute_gap"),
                **distribution(relative, "relative_gap_pct"),
            }
        )
    return summary
