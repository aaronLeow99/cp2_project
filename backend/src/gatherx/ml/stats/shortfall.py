"""Whether too few people may come to an activity (RQ2, system_design sections 12.3 and 12.6)."""

from collections.abc import Sequence

from gatherx.ml.stats.poisson_binomial import shortfall_probability

PRIOR_STRENGTH = 10  # ADR 0024
SHORTFALL_THRESHOLD = 0.25  # system_design section 12.7


def attendance_probability(attended: int, no_shows: int, average_no_show: float) -> float:
    """The Beta-Binomial posterior mean, with ten outcomes at the average as the prior."""
    if not 0 < average_no_show < 1:
        raise ValueError("The average no-show rate must be between 0 and 1")
    expected = PRIOR_STRENGTH * (1 - average_no_show)
    return (attended + expected) / (attended + no_shows + PRIOR_STRENGTH)


def may_fall_short(records: Sequence[tuple[int, int]], needed: int, average_no_show: float) -> bool:
    """Whether fewer than `needed` of these people may come.

    `records` has one (attended, no-shows) pair for each person. The answer must also hold with
    any one person's record replaced by the average, so that it never rests on one participant's
    record (ADR 0029).
    """
    average = attendance_probability(0, 0, average_no_show)
    people = [attendance_probability(*record, average_no_show) for record in records]
    without_one = ([*people[:i], average, *people[i + 1 :]] for i in range(len(people)))
    return all(
        shortfall_probability(group, needed) > SHORTFALL_THRESHOLD
        for group in (people, *without_one)
    )
