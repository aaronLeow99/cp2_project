"""Paired intervals that resample synthetic users within each seed."""

from collections.abc import Callable, Mapping, Sequence
from uuid import UUID

import numpy as np
from research.rq1.config import BOOTSTRAP_DRAWS, BOOTSTRAP_SEED
from research.rq1.evaluate import Record

Value = Callable[[Record], float | None]


def user_totals(
    users: Sequence[UUID], items: Sequence[Record], value: Value
) -> tuple[np.ndarray, np.ndarray]:
    """Per-user sum and count of a request-level value, for every user of the seed."""
    index = {user: i for i, user in enumerate(users)}
    sums, counts = np.zeros(len(users)), np.zeros(len(users))
    for item in items:
        got = value(item)
        if got is not None:
            sums[index[item.user]] += got
            counts[index[item.user]] += 1
    return sums, counts


def interval(
    totals: Mapping[int, tuple[np.ndarray, np.ndarray]],
    draws: int = BOOTSTRAP_DRAWS,
    seed: int = BOOTSTRAP_SEED,
) -> dict[str, tuple[float, float, float]]:
    """Estimate and 95% percentile interval for the pooled mean and each seed's mean.

    Each draw resamples the users of every seed with replacement; the pooled mean is the sum of
    values over the sum of requests, so it weights requests equally.
    """
    rng = np.random.default_rng(seed)
    sums, counts = {}, {}
    for key in sorted(totals):
        total, count = totals[key]
        pick = rng.integers(len(total), size=(draws, len(total)))
        sums[key], counts[key] = total[pick].sum(axis=1), count[pick].sum(axis=1)
    result = {}
    for name, (s, c) in {
        **{f"seed:{key}": (sums[key], counts[key]) for key in sums},
        "pooled": (sum(sums.values()), sum(counts.values())),
    }.items():
        with np.errstate(invalid="ignore", divide="ignore"):
            values = s / c
        low, high = np.nanpercentile(values, [2.5, 97.5])
        key = int(name.split(":")[1]) if name.startswith("seed:") else None
        point_sum = (
            totals[key][0].sum() if key is not None else sum(t[0].sum() for t in totals.values())
        )
        point_n = (
            totals[key][1].sum() if key is not None else sum(t[1].sum() for t in totals.values())
        )
        result[name] = (float(point_sum / point_n), float(low), float(high))
    return result
