"""Publish version 2 of the RQ3 results from a verified follow-up run."""

import argparse
import json
from collections import Counter
from itertools import product
from pathlib import Path

from matplotlib.figure import Figure

from research.rq3.audit import stop_reason
from research.rq3.benchmark import (
    EVALUATION_CAP,
    GENERATION_LIMIT,
    canonical,
    digest,
    git,
    snapshot,
    write_json,
)
from research.rq3.cases import ALGORITHM_SEEDS, all_cases
from research.rq3.followup import (
    BASELINES,
    BUDGET,
    METHODS,
    PUBLICATION_V1,
    ROOT,
    WEIGHTS,
)
from research.rq3.followup_stats import (
    BOOTSTRAPS,
    STATS_SEED,
    aggregate,
    balance_breakdown,
    comparisons,
)
from research.rq3.publish import FILE_LIMIT
from research.rq3.report import LABELS, PERMUTATIONS, save, write_csv


def chart(directory: Path, curves: list[dict]) -> None:
    figure = Figure(figsize=(11, 5), layout="constrained")
    axes = figure.subplots(1, 3, sharex=True, sharey=True)
    labels = {**LABELS, "hill_climb": "Snake-start local"}
    colors = ("#555555", "#7d528f", "#16745d", "#135e96", "#a14321")
    for axis, weight in zip(axes, WEIGHTS, strict=True):
        for method, color in zip(METHODS, colors, strict=True):
            data = [
                row
                for row in curves
                if row["balance_weight_tenths"] == weight and row["method"] == method
            ]
            style = {"snake": "--", "random_budget": "-.", "hill_climb": ":"}.get(
                method, "-"
            )
            axis.plot(
                [row["evaluations"] for row in data],
                [row["median_f"] for row in data],
                color=color,
                linestyle=style,
                label=labels[method],
            )
        axis.set(
            title=f"Weights {weight / 10:.1f}/{(10 - weight) / 10:.1f}",
            xscale="log",
            xlim=(1, BUDGET),
            xticks=(1, 10, 100, 1000, 10000),
            xticklabels=("1", "10", "100", "1k", "10k"),
            xlabel="Objective evaluations",
        )
        axis.grid(axis="y", alpha=0.2)
    axes[0].set_ylabel("Median per-instance best F")
    handles, labels = axes[0].get_legend_handles_labels()
    figure.legend(
        handles, labels, loc="outside lower center", ncol=len(METHODS), fontsize=8
    )
    save(figure, directory, "convergence", ("svg",))


def budgets(results: list[dict]) -> list[dict]:
    counts = Counter(
        (
            result["weight"],
            row["method"],
            row["evaluations"],
            "evaluation_cap"
            if row["method"] == "hill_climb"
            else stop_reason(row, EVALUATION_CAP, GENERATION_LIMIT),
        )
        for result in results
        for row in result["runs"]
    )
    return [
        {
            "balance_weight_tenths": weight,
            "method": method,
            "candidate_evaluations": evaluations,
            "stop_reason": reason,
            "runs": count,
        }
        for (weight, method, evaluations, reason), count in counts.items()
    ]


def finish(directory: Path, manifest: dict) -> None:
    (directory / ".gitattributes").write_bytes(
        b"*.csv text eol=lf\n*.json text eol=lf\n*.svg text eol=lf\n.gitattributes text eol=lf\n"
    )
    files = {}
    for path in sorted(directory.iterdir()):
        content = path.read_bytes().replace(b"\r\n", b"\n")
        if path.suffix == ".svg":
            content = b"\n".join(line.rstrip(b" \t") for line in content.split(b"\n"))
        path.write_bytes(content)
        files[path.name] = {"bytes": len(content), "sha256": digest(content)}
    manifest["files"] = files
    manifest["payload_bytes"] = sum(info["bytes"] for info in files.values())
    manifest_path = directory / "manifest.json"
    write_json(manifest_path, manifest)
    manifest_path.write_bytes(manifest_path.read_bytes().replace(b"\r\n", b"\n"))
    sizes = {path.name: path.stat().st_size for path in directory.iterdir()}
    if oversized := {name: size for name, size in sizes.items() if size > FILE_LIMIT}:
        raise ValueError(
            f"Publication files exceed the 5 MB review threshold: {oversized}"
        )
    print(f"{len(sizes)} files, {sum(sizes.values()):,} bytes")


def publish(raw: Path, output: Path) -> None:
    manifest = json.loads((raw / "manifest.json").read_bytes())
    if manifest["sample"] or manifest["status"] != "complete":
        raise ValueError("A complete full follow-up run is required")
    cases = all_cases()
    log = (raw / "runs.jsonl").read_bytes()
    for key, data in (
        ("runs_sha256", log),
        ("dataset_sha256", canonical([snapshot(case) for case in cases])),
        ("config_sha256", canonical(manifest["config"])),
        (
            "lock_file_lf_sha256",
            (ROOT / manifest["lock_file"]).read_bytes().replace(b"\r\n", b"\n"),
        ),
        ("version_one_runs_sha256", (PUBLICATION_V1 / "runs.csv").read_bytes()),
    ):
        if digest(data) != manifest[key]:
            raise ValueError(f"Checksum mismatch for {key}")
    results = [json.loads(line) for line in log.splitlines()]
    if [(result["weight"], result["case"]) for result in results] != [
        (weight, case.id) for weight, case in product(WEIGHTS, cases)
    ]:
        raise ValueError("The result grid is incomplete")
    expected = {
        ("snake", None),
        *product((method for method in METHODS if method != "snake"), ALGORITHM_SEEDS),
    }
    for result in results:
        actual = [(row["method"], row["seed"]) for row in result["runs"]]
        if len(actual) != len(expected) or set(actual) != expected:
            raise ValueError(
                f"Missing or duplicate method or seed for {result['case']}"
            )
    if sum(len(result["runs"]) for result in results) != manifest["run_count"]:
        raise ValueError("Run count differs from the manifest")

    summary, paired, curves = aggregate(cases, results)
    overall, stratified = comparisons(cases, paired)
    output.mkdir(parents=True, exist_ok=False)
    for name, rows in (
        ("summary", summary),
        ("paired-overall", overall),
        ("paired-by-density", stratified),
        ("paired-by-instance", paired),
        ("balance-harm", balance_breakdown(paired)),
        ("convergence", curves),
        ("budget", budgets(results)),
    ):
        write_csv(output / f"{name}.csv", rows)
    for weight in WEIGHTS:
        write_csv(
            output / f"runs-w{weight:02d}.csv",
            (
                {
                    "case": result["case"],
                    "objective_scale": result["objective_scale"],
                    "balance_denominator": result["balance_denominator"],
                    "pair_count": result["pair_count"],
                    **{
                        key: canonical(value).decode("utf-8")
                        if isinstance(value, list)
                        else value
                        for key, value in row.items()
                    },
                }
                for result in results
                if result["weight"] == weight
                for row in result["runs"]
            ),
        )
    chart(output, curves)
    statistics = {
        "family_size": len(overall),
        "baselines": BASELINES,
        "primary": "two-sided signed-rank sign permutations",
        "sensitivity": "two-sided continuity-corrected normal approximation",
        "zero_method": "wilcox",
        "rank_rounding_decimals": 12,
        "p_adjustment": "Holm over the full family, applied to each p-value calculation",
        "permutations": PERMUTATIONS,
        "bootstrap_samples": BOOTSTRAPS,
        "seed": STATS_SEED,
        "strata": ["players", "teams", "rating_regime", "density_pct"],
        "representative": "middle objective; tie-break by seed; retain both components of that run",
    }
    finish(
        output,
        {
            **manifest,
            "analysis_commit": git("rev-parse", "HEAD"),
            "statistics": statistics,
            "statistics_sha256": digest(canonical(statistics)),
        },
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("raw", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    publish(args.raw, args.output)
