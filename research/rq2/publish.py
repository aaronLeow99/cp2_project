"""Publish aggregate metrics and frequency-bin calibration plots."""

import csv
from collections.abc import Mapping
from datetime import date
from pathlib import Path

from matplotlib import rc_context
from matplotlib.figure import Figure

from research.rq2.evaluation import DateBootstrap, brier_losses, reliability, scores
from research.rq2.models import GROUPS, PARAMETERS, Probabilities, Targets

BASELINES = ("historical_rate", "overall_rate")
type Key = tuple[str, str, str]


def write_csv(path: Path, rows: list[dict]) -> None:
    with path.open("x", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def chart(path: Path, rows: list[dict]) -> None:
    fig = Figure(figsize=(11, 5.5), layout="constrained")
    axes = fig.subplots(1, 2, sharey=True)
    colors = dict(
        zip((*PARAMETERS, *BASELINES), ("#135d88", "#a04724", "#476d32", "#725275", "#555555"))
    )
    for group, axis in zip(GROUPS, axes, strict=True):
        axis.plot([0, 1], [0, 1], color="0.75", linestyle=":", label="Ideal")
        for model in (*PARAMETERS, *BASELINES):
            for stage in ("baseline",) if model in BASELINES else ("raw", "calibrated"):
                points = [
                    row
                    for row in rows
                    if row["group"] == ("shared" if model in BASELINES else group)
                    and row["method"] == model
                    and row["stage"] == stage
                ]
                axis.plot(
                    [row["mean_probability"] for row in points],
                    [row["observed_rate"] for row in points],
                    color=colors[model],
                    marker=".",
                    linestyle="--" if stage == "raw" else "-",
                    label=f"{model.replace('_', ' ')} ({stage})",
                )
        axis.set(
            xlim=(0, 1), ylim=(0, 1), title=group.title(), xlabel="Predicted no-show probability"
        )
        axis.set_aspect("equal")
    axes[0].set_ylabel("Observed no-show frequency")
    handles, labels = axes[0].get_legend_handles_labels()
    fig.legend(handles, labels, loc="outside lower center", ncol=3, fontsize=8)
    with rc_context({"svg.hashsalt": "t-6.04-calibration"}):
        fig.savefig(path, metadata={"Date": None})
    path.write_bytes(b"\n".join(line.rstrip(b" \t\r") for line in path.read_bytes().split(b"\n")))


def publish(
    directory: Path,
    target: Targets,
    dates: list[date],
    predictions: Mapping[Key, Probabilities],
) -> None:
    bootstrap = DateBootstrap.build(dates)
    losses, rows, curves, contrasts = {}, [], [], []
    for (group, method, stage), probability in predictions.items():
        key = {"group": group, "method": method, "stage": stage}
        bins = reliability(target, probability)
        loss = brier_losses(target, probability)
        losses[group, method, stage] = loss
        low, high = bootstrap.interval(loss)
        rows.append(
            {**key, **scores(target, probability, bins), "brier_low": low, "brier_high": high}
        )
        curves.extend({**key, **row} for row in bins)

    def compare(kind: str, group: str, method: str, reference: str, delta: Probabilities) -> None:
        low, high = bootstrap.interval(delta)
        contrasts.append(
            {
                "contrast": kind,
                "group": group,
                "method": method,
                "reference": reference,
                "gain": float(delta.mean()),
                "low": low,
                "high": high,
            }
        )

    for method in PARAMETERS:
        for group in GROUPS:
            adjusted = losses[group, method, "calibrated"]
            for baseline in BASELINES:
                compare(
                    "baseline_minus_calibrated",
                    group,
                    method,
                    baseline,
                    losses["shared", baseline, "baseline"] - adjusted,
                )
        compare(
            "main_minus_supplemental",
            "supplemental",
            method,
            "main",
            losses["main", method, "calibrated"] - losses["supplemental", method, "calibrated"],
        )
    directory.mkdir(parents=True, exist_ok=False)
    write_csv(directory / "metrics.csv", rows)
    write_csv(directory / "paired-brier.csv", contrasts)
    write_csv(directory / "calibration.csv", curves)
    chart(directory / "calibration.svg", curves)
