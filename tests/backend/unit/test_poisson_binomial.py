from itertools import product
from math import prod
from unittest import TestCase

from gatherx.ml.stats.poisson_binomial import expected_attendance, pmf, shortfall_probability


class PoissonBinomialTests(TestCase):
    def test_fixed_roster_reports_mean_and_strict_shortfall(self) -> None:
        probabilities = [0.2, 0.5, 0.9]
        self.assertAlmostEqual(expected_attendance(probabilities), 1.6)
        self.assertAlmostEqual(shortfall_probability(probabilities, 2), 0.45)
        self.assertAlmostEqual(pmf(probabilities)[2], 0.46)

    def test_matches_enumeration_and_distribution_properties(self) -> None:
        for n in range(13):
            with self.subTest(n=n):
                probabilities = [((i * 7) % 13) / 12 for i in range(n)]
                oracle = [0.0] * (n + 1)
                for outcomes in product((0, 1), repeat=n):
                    oracle[sum(outcomes)] += prod(
                        p if outcome else 1 - p
                        for p, outcome in zip(probabilities, outcomes, strict=True)
                    )
                distribution = pmf(probabilities)
                for actual, expected in zip(distribution, oracle, strict=True):
                    self.assertAlmostEqual(actual, expected)
                self.assertAlmostEqual(sum(distribution), 1)
                mean = sum(probabilities)
                self.assertAlmostEqual(sum(k * mass for k, mass in enumerate(distribution)), mean)
                self.assertAlmostEqual(expected_attendance(probabilities), mean)
                for threshold in range(n + 2):
                    self.assertAlmostEqual(
                        shortfall_probability(probabilities, threshold), sum(oracle[:threshold])
                    )

    def test_deterministic_outcomes(self) -> None:
        self.assertEqual(pmf([]), [1.0])
        self.assertEqual(expected_attendance([]), 0)
        self.assertEqual(pmf([0, 1, 1]), [0, 0, 1, 0])
        self.assertEqual(shortfall_probability([0, 1, 1], 0), 0)
        self.assertEqual(shortfall_probability([0, 1, 1], 2), 0)
        self.assertEqual(shortfall_probability([0, 1, 1], 3), 1)
        self.assertEqual(shortfall_probability([0, 1, 1], 4), 1)

    def test_invalid_probabilities(self) -> None:
        for invalid in (-0.01, 1.01, float("nan"), float("inf")):
            with self.subTest(invalid=invalid):
                with self.assertRaises(ValueError):
                    pmf([invalid])
                with self.assertRaises(ValueError):
                    expected_attendance([invalid])
                with self.assertRaises(ValueError):
                    shortfall_probability([invalid], 0)
