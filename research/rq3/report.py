"""Aggregate per-instance RQ3 evidence and render thesis figures."""

import csv
from collections import defaultdict
from collections.abc import Iterable
from math import comb
from pathlib import Path
from statistics import median

import numpy as np
from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.figure import Figure
from scipy.stats import PermutationMethod, rankdata, wilcoxon

from research.rq3.cases import ALGORITHM_SEEDS, Case
from research.rq3.exact import EXACT_MAX_PLAYERS, SOLVER_SEED

GA = ("ga_snake", "ga_unseeded")
METHODS = ("random", "snake", *GA, "random_budget", "cp_sat")
LABELS = {
    "random": "Random draw",
    "snake": "Snake",
    "ga_snake": "GA with snake seed",
    "ga_unseeded": "GA without snake seed",
    "random_budget": "Budget-matched random",
    "cp_sat": "CP-SAT",
}


def write_csv(path: Path, rows: Iterable[dict]) -> None:
    rows = list(rows)
    with path.open("w", encoding="utf-8", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def metric(row: dict, result: dict) -> dict:
    return {
        **row,
        "f": row["objective"] / result["objective_scale"],
        "balance": row["spread"] / result["balance_denominator"],
        "repeat_penalty": row["repeated"] / max(1, result["pair_count"]),
    }


def wilcoxon_effect(differences: np.ndarray) -> dict:
    """Return the two-sided signed-rank statistic and directional rank-biserial effect."""
    nonzero = differences[differences != 0]
    ties = len(differences) - len(nonzero)
    if not len(nonzero):
        return {"ties": ties, "nonzero": 0, "w": None, "p": None, "rank_biserial": None}
    ranks = rankdata(abs(nonzero))
    signed = wilcoxon(
        nonzero,
        zero_method="wilcox",
        alternative="two-sided",
        method=PermutationMethod(n_resamples=9_999, rng=np.random.default_rng(42)),
    )
    effect = np.sum(ranks * np.sign(nonzero)) / np.sum(ranks)
    return {
        "ties": ties,
        "nonzero": len(nonzero),
        "w": float(signed.statistic),
        "p": float(signed.pvalue),
        "rank_biserial": float(effect),
    }


def paired_results(cases: list[Case], improvements: dict[str, list[float]]) -> list[dict]:
    strata = defaultdict(list)
    for index, case in enumerate(cases):
        strata[case.n, case.k, case.regime, case.density].append(index)
    rng = np.random.default_rng(42)
    sampled = np.concatenate(
        [
            rng.choice(indices, size=(10_000, len(indices)), replace=True)
            for indices in strata.values()
        ],
        axis=1,
    )
    rows = []
    for method, values in improvements.items():
        differences = np.asarray(values).round(12)
        low, high = np.percentile(np.median(differences[sampled], axis=1), [2.5, 97.5])
        rows.append(
            {
                "method": method,
                "instances": len(values),
                "median_improvement": float(np.median(differences)),
                "ci_low": low,
                "ci_high": high,
                "wins": int(sum(differences > 0)),
                "losses": int(sum(differences < 0)),
                **wilcoxon_effect(differences),
                "p_holm": None,
            }
        )
    valid = sorted((row for row in rows if row["p"] is not None), key=lambda row: row["p"])
    last = 0.0
    for index, row in enumerate(valid):
        last = min(1.0, max(last, (len(valid) - index) * row["p"]))
        row["p_holm"] = last
    return rows


def summaries(results: list[dict], cases: list[Case]) -> list[dict]:
    rows = []
    for n in ("all", *sorted({case.n for case in cases})):
        block = [result for result, case in zip(results, cases) if n == "all" or case.n == n]
        for method in METHODS:
            selected = [
                [
                    metric(row, result)
                    for row in result["runs"]
                    if row["method"] == method and row["objective"] is not None
                ]
                for result in block
            ]
            selected = [instance for instance in selected if instance]
            if not selected:
                continue
            f = np.asarray([median(row["f"] for row in instance) for instance in selected])
            runtimes = [row["runtime_ms"] for instance in selected for row in instance]
            rows.append(
                {
                    "players": n,
                    "method": method,
                    "instances": len(selected),
                    "runs": len(runtimes),
                    "median_f": np.median(f),
                    "f_q1": np.percentile(f, 25),
                    "f_q3": np.percentile(f, 75),
                    "median_balance": median(
                        median(row["balance"] for row in instance) for instance in selected
                    ),
                    "median_repetition": median(
                        median(row["repeat_penalty"] for row in instance) for instance in selected
                    ),
                    "median_ms": median(runtimes),
                    "p95_ms": np.percentile(runtimes, 95),
                }
            )
    return rows


def solver_rows(results: list[dict], cases: list[Case]) -> list[dict]:
    rows = []
    for result, case in zip(results, cases):
        ref = next((row for row in result["runs"] if row["method"] == "cp_sat"), None)
        if ref is None:
            continue
        scale = result["objective_scale"]
        record = {
            "case": case.id,
            "players": case.n,
            "status": ref["status"],
            "integer_scale": scale,
            "runtime_ms": ref["runtime_ms"],
            "incumbent": (ref["objective"] / scale if ref["objective"] is not None else None),
            "best_bound": ref["bound"] / scale,
        }
        for method in GA:
            score = median(row["objective"] for row in result["runs"] if row["method"] == method)
            gap = (score - ref["bound"]) / scale
            if gap < 0:
                raise RuntimeError("GA scored below the solver's certified lower bound")
            record[f"{method}_gap_upper"] = gap
            record[f"{method}_exact_gap"] = gap if ref["status"] == "OPTIMAL" else None
        rows.append(record)
    return rows


def checkpoints(results: list[dict]) -> list[dict]:
    rows = []
    checkpoints = (80, 500, 1_000, 2_000, 4_000, 8_000, 12_000, 15_680)
    for method in GA:
        series = []
        for result in results:
            curves = [row["convergence"] for row in result["runs"] if row["method"] == method]
            samples = np.asarray(
                [
                    [
                        curve[np.searchsorted([point[0] for point in curve], x, side="right") - 1][
                            1
                        ]
                        / result["objective_scale"]
                        for x in checkpoints
                    ]
                    for curve in curves
                ]
            )
            series.append(np.median(samples, axis=0))
        by_case = np.asarray(series)
        for index, x in enumerate(checkpoints):
            q1, middle, q3 = np.percentile(by_case[:, index], [25, 50, 75])
            rows.append(
                {"method": method, "evaluations": x, "median_f": middle, "q1": q1, "q3": q3}
            )
    return rows


def save(figure: Figure, directory: Path, name: str) -> None:
    FigureCanvasAgg(figure)
    figure.savefig(directory / f"{name}.svg", bbox_inches="tight")
    figure.savefig(directory / f"{name}.pdf", bbox_inches="tight")


def plots(
    directory: Path,
    cases: list[Case],
    results: list[dict],
    summary: list[dict],
    curves: list[dict],
    improvements: dict[str, list[float]],
) -> None:
    figure = Figure(figsize=(7, 4), layout="constrained")
    axis = figure.subplots()
    for method, color in zip(GA, ("#135e96", "#a14321")):
        trace = [row for row in curves if row["method"] == method]
        x = [row["evaluations"] for row in trace]
        axis.plot(x, [row["median_f"] for row in trace], label=LABELS[method], color=color)
        axis.fill_between(
            x, [row["q1"] for row in trace], [row["q3"] for row in trace], color=color, alpha=0.18
        )
    baseline = next(row for row in summary if row["players"] == "all" and row["method"] == "snake")
    axis.axhline(baseline["median_f"], linestyle="--", color="0.4", label="Snake median")
    axis.set(
        xlabel="Objective evaluations", ylabel="Best F (lower is better)", title="GA convergence"
    )
    axis.legend()
    save(figure, directory, "convergence")

    figure = Figure(figsize=(9, 4), layout="constrained")
    panels = figure.subplots(1, 2, sharey=True)
    for axis, method in zip(panels, GA):
        density = (0, 25, 60)
        values = [
            [x for x, case in zip(improvements[method], cases) if case.density == d]
            for d in density
        ]
        axis.boxplot(values, tick_labels=[f"{d}%" for d in density], showfliers=False)
        axis.axhline(0, color="0.4", linestyle="--")
        axis.set(xlabel="Prior-pair density target", title=LABELS[method])
    panels[0].set_ylabel("Paired F improvement over snake")
    save(figure, directory, "paired-improvement")

    figure = Figure(figsize=(7, 4), layout="constrained")
    axis = figure.subplots()
    for method in METHODS:
        selected = [row for row in summary if row["players"] != "all" and row["method"] == method]
        axis.scatter(
            [row["median_ms"] for row in selected],
            [row["median_f"] for row in selected],
            s=23,
            label=LABELS[method],
        )
    axis.axvline(2_000, color="0.4", linestyle="--", label="2 s reference")
    axis.set(
        xscale="log",
        xlabel="Median runtime by roster size (ms)",
        ylabel="Median F",
        title="Runtime and objective by roster size",
    )
    axis.legend(fontsize=8)
    save(figure, directory, "runtime-objective")

    figure = Figure(figsize=(8, 4), layout="constrained")
    axis = figure.subplots()
    imbalance = [
        [
            median(scores)
            for result in results
            if (
                scores := [
                    row["win_imbalance"]
                    for row in result["runs"]
                    if row["method"] == method and row["win_imbalance"] is not None
                ]
            )
        ]
        for method in METHODS
    ]
    axis.boxplot(
        imbalance, tick_labels=[LABELS[method] for method in METHODS], orientation="horizontal"
    )
    axis.set(
        xlabel="Absolute predicted win probability difference from 0.5",
        title="Two-team balance under the frozen OpenSkill model",
    )
    save(figure, directory, "predicted-win-imbalance")


def export(directory: Path, cases: list[Case], results: list[dict]) -> None:
    if len(cases) != 360 or len({result["case"] for result in results}) != len(cases):
        raise RuntimeError("Benchmark data coverage is incomplete")
    improvements: dict[str, list[float]] = {method: [] for method in GA}
    for case, result in zip(cases, results, strict=True):
        if result["case"] != case.id:
            raise RuntimeError("Benchmark output does not match its case snapshot")
        problem = case.problem()
        expected = [("snake", None)]
        expected.extend(
            (method, seed)
            for seed in ALGORITHM_SEEDS
            for method in ("ga_snake", "ga_unseeded", "random", "random_budget")
        )
        if case.n <= EXACT_MAX_PLAYERS:
            expected.append(("cp_sat", SOLVER_SEED))
        if [(row["method"], row["seed"]) for row in result["runs"]] != expected:
            raise RuntimeError("Benchmark method or seed coverage is incomplete")
        for row in result["runs"]:
            if row["teams"] is None:
                if row["method"] != "cp_sat" or row["status"] != "UNKNOWN":
                    raise RuntimeError("A non-solver method did not produce a grouping")
                continue
            score = problem.score(tuple(tuple(team) for team in row["teams"]))
            if (score.spread, score.repeated, score.objective) != (
                row["spread"],
                row["repeated"],
                row["objective"],
            ):
                raise RuntimeError("Saved grouping does not reproduce its score")
        baseline = next(row for row in result["runs"] if row["method"] == "snake")
        for method in GA:
            runs = [row for row in result["runs"] if row["method"] == method]
            if [row["seed"] for row in runs] != list(ALGORITHM_SEEDS):
                raise RuntimeError("GA seed coverage is incomplete")
            difference = baseline["objective"] - median(row["objective"] for row in runs)
            improvements[method].append(difference / result["objective_scale"])

    summary = summaries(results, cases)
    reference = solver_rows(results, cases)
    if len(reference) != 252:
        raise RuntimeError("Expected 252 CP-SAT attempts")
    curves = checkpoints(results)
    groups = defaultdict(list)
    for case in cases:
        groups[case.n, case.k, case.regime, case.density].append(
            len(case.problem().teammate_pairs) / comb(case.n, 2)
        )
    write_csv(
        directory / "scenarios.csv",
        [
            {
                "players": n,
                "teams": k,
                "rating_regime": regime,
                "target_density_pct": density,
                "instances": len(values),
                "median_realized_density": median(values),
            }
            for (n, k, regime, density), values in groups.items()
        ],
    )
    write_csv(directory / "summary.csv", summary)
    write_csv(directory / "solver.csv", reference)
    write_csv(directory / "paired.csv", paired_results(cases, improvements))
    write_csv(
        directory / "case-paired.csv",
        [
            {"case": case.id, **{method: values[index] for method, values in improvements.items()}}
            for index, case in enumerate(cases)
        ],
    )
    write_csv(directory / "convergence.csv", curves)
    plots(directory, cases, results, summary, curves, improvements)
