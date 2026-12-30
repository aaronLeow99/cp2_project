"""Compare the attendance DP with exact enumeration of fixed Bernoulli inputs."""

from itertools import product
from math import prod
from unittest import TestCase

from hypothesis import given, settings
from hypothesis import strategies as st

from gatherx.ml.stats.poisson_binomial import (
    expected_attendance,
    pmf,
    shortfall_probability,
)

PROBABILITY_SCALE = 1000


class PoissonBinomialPropertyTests(TestCase):
    @settings(max_examples=100, derandomize=True, deadline=None)
    @given(
        st.lists(
            st.one_of(
                st.sampled_from((0, 1, PROBABILITY_SCALE - 1, PROBABILITY_SCALE)),
                st.integers(0, PROBABILITY_SCALE),
            ),
            max_size=12,
        )
    )
    def test_matches_exact_outcome_weights(self, ticks: list[int]) -> None:
        n = len(ticks)
        weights = [0] * (n + 1)
        for outcomes in product((False, True), repeat=n):
            weights[sum(outcomes)] += prod(
                probability if attends else PROBABILITY_SCALE - probability
                for probability, attends in zip(ticks, outcomes, strict=True)
            )

        denominator = PROBABILITY_SCALE**n
        self.assertEqual(sum(weights), denominator)
        probabilities = [probability / PROBABILITY_SCALE for probability in ticks]
        for actual, weight in zip(pmf(probabilities), weights, strict=True):
            self.assertAlmostEqual(actual, weight / denominator, places=12)
        expected_count = sum(attendance * weight for attendance, weight in enumerate(weights))
        self.assertAlmostEqual(
            expected_attendance(probabilities), expected_count / denominator, places=12
        )
        for minimum in range(-1, n + 2):
            expected_risk = sum(weights[: max(0, minimum)]) / denominator
            self.assertAlmostEqual(
                shortfall_probability(probabilities, minimum), expected_risk, places=12
            )
