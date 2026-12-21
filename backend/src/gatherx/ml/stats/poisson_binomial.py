"""Attendance counts under conditionally independent Bernoulli trials."""

from collections.abc import Sequence
from math import fsum


def _validate(probabilities: Sequence[float]) -> None:
    if any(not 0 <= p <= 1 for p in probabilities):
        raise ValueError("Attendance probabilities must be in [0, 1]")


def pmf(p: Sequence[float]) -> list[float]:
    """Return P(X=k) at each index k for independent Bernoulli trials."""
    _validate(p)
    mass = [1.0] + [0.0] * len(p)
    for count, probability in enumerate(p, start=1):
        failure = 1 - probability
        for k in range(count, 0, -1):
            mass[k] = mass[k] * failure + mass[k - 1] * probability
        mass[0] *= failure
    return mass


def shortfall_probability(p: Sequence[float], m: int) -> float:
    """Return P(X < m) under independence, where m is the minimum attendance."""
    if 0 < m <= len(p):
        return min(1.0, fsum(pmf(p)[:m]))
    _validate(p)
    return float(m > 0)


def expected_attendance(p: Sequence[float]) -> float:
    """Return the expected headcount from the marginals, even with dependence."""
    _validate(p)
    return fsum(p)
