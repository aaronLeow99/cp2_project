"""Pair RQ3 follow-up results by instance and summarize the full test family."""

from bisect import bisect_right
from collections import defaultdict
from itertools import product

import numpy as np

from research.rq3.audit import GA, representative
from research.rq3.cases import PAIR_DENSITIES, Case
from research.rq3.followup import BASELINES, BUDGET, METHODS, WEIGHTS
from research.rq3.report import metric, wilcoxon_effect

BOOTSTRAPS = 10_000
STATS_SEED = 42
COMPONENTS = ("f_gain", "balance_gain", "repeat_gain")


def pairs(case: Case, result: dict, selected: dict) -> list[dict]:
    rows = []
    for ga, reference in product(GA, BASELINES):
        actual, baseline = selected[ga], selected[reference]
        objective_gain = baseline["objective"] - actual["objective"]
        rows.append(
            {
                "case": case.id,
                "players": case.n,
                "teams": case.k,
                "rating_regime": case.regime,
                "density_pct": case.density,
                "balance_weight_tenths": result["weight"],
                "ga": ga,
                "baseline": reference,
                "ga_seed": actual["seed"],
                "baseline_seed": baseline["seed"],
                "ga_f": actual["f"],
                "baseline_f": baseline["f"],
                "f_gain": objective_gain / result["objective_scale"],
                "relative_f_gain_pct": 100 * objective_gain / baseline["objective"]
                if baseline["objective"]
                else None,
                "balance_gain": (baseline["spread"] - actual["spread"])
                / result["balance_denominator"],
                "repeat_gain": (baseline["repeated"] - actual["repeated"])
                / max(1, result["pair_count"]),
            }
        )
    return rows


def holm(p_values: list[float | None]) -> list[float | None]:
    """Apply step-down Holm correction, reserving a slot for any all-zero contrast."""
    ranked = sorted(
        (value, index) for index, value in enumerate(p_values) if value is not None
    )
    adjusted: list[float | None] = [None] * len(p_values)
    largest = 0.0
    for rank, (value, index) in enumerate(ranked):
        largest = min(1.0, max(largest, value * (len(p_values) - rank)))
        adjusted[index] = largest
    return adjusted


def bootstrap_indices(cases: list[Case]) -> np.ndarray:
    strata = defaultdict(list)
    for index, case in enumerate(cases):
        strata[case.n, case.k, case.regime, case.density].append(index)
    generator = np.random.default_rng(STATS_SEED)
    return np.concatenate(
        [
            generator.choice(group, size=(BOOTSTRAPS, len(group)))
            for group in strata.values()
        ],
        axis=1,
    )


def paired_summary(block: list[dict], sampled: np.ndarray) -> dict:
    row = {"instances": len(block)}
    for field in COMPONENTS:
        values = np.array([pair[field] for pair in block])
        low, high = np.percentile(np.median(values[sampled], axis=1), [2.5, 97.5])
        row.update(
            {
                f"{field}_median": np.median(values),
                f"{field}_low": low,
                f"{field}_high": high,
            }
        )
    relative = [
        pair["relative_f_gain_pct"]
        for pair in block
        if pair["relative_f_gain_pct"] is not None
    ]
    row.update(
        relative_f_gain_pct_median=np.median(relative) if relative else None,
        relative_n=len(relative),
        wins=sum(pair["f_gain"] > 0 for pair in block),
        losses=sum(pair["f_gain"] < 0 for pair in block),
        ties=sum(pair["f_gain"] == 0 for pair in block),
    )
    return row


def comparisons(cases: list[Case], paired: list[dict]) -> tuple[list[dict], list[dict]]:
    by_method = defaultdict(list)
    for row in paired:
        by_method[row["balance_weight_tenths"], row["ga"], row["baseline"]].append(row)
    all_indices = bootstrap_indices(cases)
    by_density = {
        density: bootstrap_indices([case for case in cases if case.density == density])
        for density in PAIR_DENSITIES
    }
    overall, strata = [], []
    for (weight, ga, baseline), block in by_method.items():
        if [row["case"] for row in block] != [case.id for case in cases]:
            raise ValueError("Unexpected pairing order or case coverage")
        key = {"balance_weight_tenths": weight, "ga": ga, "baseline": baseline}
        test = wilcoxon_effect(np.array([row["f_gain"] for row in block]).round(12))
        overall.append({**key, **paired_summary(block, all_indices), **test})
        for density, sampled in by_density.items():
            selected = [row for row in block if row["density_pct"] == density]
            strata.append(
                {**key, "density_pct": density, **paired_summary(selected, sampled)}
            )
    for field in ("p", "normal_p"):
        for row, adjusted in zip(
            overall, holm([row[field] for row in overall]), strict=True
        ):
            row[f"{field}_holm"] = adjusted
    return overall, strata


def balance_breakdown(paired: list[dict]) -> list[dict]:
    """Count exact balance losses and F ties by scenario at the original weights."""
    grouped = defaultdict(list)
    for row in paired:
        if row["balance_weight_tenths"] != 7 or row["baseline"] != "snake":
            continue
        density = row["density_pct"]
        regime = row["rating_regime"]
        roster = row["players"], row["teams"]
        for key in (
            ("overall", "", "", "", ""),
            ("density", density, "", "", ""),
            ("rating", "", regime, "", ""),
            ("roster", "", "", *roster),
            ("density_rating_roster", density, regime, *roster),
        ):
            grouped[row["ga"], *key].append(row)
    return [
        {
            "ga": ga,
            "scope": scope,
            "density_pct": density,
            "rating_regime": regime,
            "players": n,
            "teams": k,
            "instances": len(rows),
            "f_ties": sum(row["f_gain"] == 0 for row in rows),
            "balance_worse": len(losses),
            "balance_worse_pct": 100 * len(losses) / len(rows),
            "max_balance_increase": max(losses, default=0),
        }
        for (ga, scope, density, regime, n, k), rows in grouped.items()
        for losses in [
            [-row["balance_gain"] for row in rows if row["balance_gain"] < 0]
        ]
    ]


def aggregate(
    cases: list[Case], results: list[dict]
) -> tuple[list[dict], list[dict], list[dict]]:
    by_method = defaultdict(list)
    traces = defaultdict(list)
    paired = []
    checkpoints = (1, 20, 40, *range(80, BUDGET, 78), BUDGET)
    for weight in WEIGHTS:
        selected_results = [result for result in results if result["weight"] == weight]
        for case, result in zip(cases, selected_results, strict=True):
            if case.id != result["case"]:
                raise ValueError("Unexpected run order or case coverage")
            selected = {}
            for method in METHODS:
                runs = [row for row in result["runs"] if row["method"] == method]
                selected[method] = metric(representative(runs), result)
                by_method[weight, method].append(selected[method])
                scores = []
                for row in runs:
                    events = row["convergence"] or ((1, row["objective"]),)
                    steps, objectives = zip(*events, strict=True)
                    scores.append(
                        [
                            objectives[bisect_right(steps, step) - 1]
                            / result["objective_scale"]
                            for step in checkpoints
                        ]
                    )
                traces[weight, method].append(np.median(scores, axis=0))
            paired.extend(pairs(case, result, selected))
    summary = [
        {
            "balance_weight_tenths": weight,
            "method": method,
            "instances": len(rows),
            "median_f": np.median([row["f"] for row in rows]),
            "median_b_norm": np.median([row["balance"] for row in rows]),
            "median_r_norm": np.median([row["repeat_penalty"] for row in rows]),
        }
        for (weight, method), rows in by_method.items()
    ]
    curves = [
        {
            "balance_weight_tenths": weight,
            "method": method,
            "evaluations": step,
            "q1": q1,
            "median_f": center,
            "q3": q3,
        }
        for (weight, method), values in traces.items()
        for step, (q1, center, q3) in zip(
            checkpoints, np.percentile(values, [25, 50, 75], axis=0).T, strict=True
        )
    ]
    return summary, paired, curves
