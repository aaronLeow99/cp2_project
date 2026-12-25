"""The estimate behind the host's shortfall warning (ADR 0029, system_design 12.3 and 12.6)."""

import pytest

from gatherx.ml.stats.poisson_binomial import shortfall_probability
from gatherx.ml.stats.shortfall import attendance_probability, may_fall_short

NEW = (0, 0)
UNRELIABLE = (0, 20)


@pytest.mark.parametrize(
    ("attended", "no_shows", "expected"), [(0, 0, 0.9), (0, 1, 9 / 11), (10, 0, 0.95)]
)
def test_a_record_moves_the_average_by_ten_outcomes_of_prior(
    attended: int, no_shows: int, expected: float
) -> None:
    assert attendance_probability(attended, no_shows, 0.1) == pytest.approx(expected)


@pytest.mark.parametrize("average", [0, 1, -0.1, 1.1, float("nan")])
def test_an_average_without_both_outcomes_is_refused(average: float) -> None:
    with pytest.raises(ValueError, match="between 0 and 1"):
        attendance_probability(0, 0, average)


@pytest.mark.parametrize(
    ("people", "needed", "risk", "warn"),
    [(5, 5, 0.41, True), (5, 4, 0.08, False), (10, 9, 0.26, True), (10, 8, 0.07, False)],
)
def test_with_average_people_only_the_numbers_decide(
    people: int, needed: int, risk: float, warn: bool
) -> None:
    assert shortfall_probability([0.9] * people, needed) == pytest.approx(risk, abs=0.005)
    assert may_fall_short([NEW] * people, needed, 0.1) is warn


def test_one_persons_record_never_decides_the_answer() -> None:
    others = [NEW] * 4
    chances = [attendance_probability(*record, 0.1) for record in [UNRELIABLE, *others]]
    assert shortfall_probability(chances, 4) > 0.25  # this one record alone passes the line
    for position in range(5):
        group = [*others[:position], UNRELIABLE, *others[position:]]
        assert may_fall_short(group, 4, 0.1) is False
    # With two such records the answer no longer rests on either one of them.
    assert may_fall_short([UNRELIABLE, UNRELIABLE, *others[:3]], 4, 0.1) is True
    # A good record does not hide a warning that the numbers alone give.
    assert may_fall_short([(20, 0), *others], 5, 0.1) is True


def test_nobody_needed_is_never_short() -> None:
    assert may_fall_short([UNRELIABLE] * 5, 0, 0.1) is False
