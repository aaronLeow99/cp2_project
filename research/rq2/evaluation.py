"""Scoring and paired date-block uncertainty for fixed held-out predictions."""

from dataclasses import dataclass
from datetime import date

import numpy as np
from sklearn.metrics import average_precision_score, log_loss, roc_auc_score

from research.rq2.models import Probabilities, Targets

BOOTSTRAP_SEED = 2026
DRAWS = 10_000
BINS = 10


def brier_losses(target: Targets, probability: Probabilities) -> Probabilities:
    return (probability - target) ** 2


def reliability(target: Targets, probability: Probabilities) -> list[dict[str, int | float]]:
    indexes = np.minimum((probability * BINS).astype(int), BINS - 1)
    rows = []
    for index in range(BINS):
        mask = indexes == index
        if np.any(mask):
            rows.append(
                {
                    "bin": index,
                    "count": int(np.sum(mask)),
                    "mean_probability": float(np.mean(probability[mask])),
                    "observed_rate": float(np.mean(target[mask])),
                }
            )
    return rows


def scores(
    target: Targets, probability: Probabilities, bins: list[dict[str, int | float]]
) -> dict[str, float]:
    return {
        "brier": float(brier_losses(target, probability).mean()),
        "log_loss": float(log_loss(target, probability, labels=[0, 1])),
        "ece": sum(
            row["count"] * abs(row["mean_probability"] - row["observed_rate"]) for row in bins
        )
        / len(target),
        "pr_auc_average_precision": float(average_precision_score(target, probability)),
        "roc_auc": float(roc_auc_score(target, probability)),
    }


@dataclass(frozen=True)
class DateBootstrap:
    membership: Targets
    multiplicities: Targets
    sampled_row_counts: Targets

    @classmethod
    def build(cls, dates: list[date], draws: int = DRAWS) -> DateBootstrap:
        groups = {day: index for index, day in enumerate(sorted(set(dates)))}
        if len(groups) < 2:
            raise ValueError("At least two held-out date blocks are required")
        membership = np.asarray([groups[day] for day in dates], dtype=np.int64)
        rng = np.random.default_rng(BOOTSTRAP_SEED)
        indices = rng.integers(len(groups), size=(draws, len(groups)))
        multiplicities = np.stack([np.bincount(row, minlength=len(groups)) for row in indices])
        return cls(membership, multiplicities, multiplicities @ np.bincount(membership))

    def interval(self, values: Probabilities) -> tuple[float, float]:
        sums = np.bincount(self.membership, weights=values, minlength=self.multiplicities.shape[1])
        averages = (self.multiplicities @ sums) / self.sampled_row_counts
        low, high = np.percentile(averages, [2.5, 97.5])
        return float(low), float(high)
