"""Check Bayesian shrinkage and the published exploratory grouping."""

from fractions import Fraction
from unittest import TestCase

import numpy as np
from hypothesis import given
from hypothesis import strategies as st

from research.rq2.followup import BAYES_KEY, bayesian_no_show, strata, verify_brier
from research.rq2.prior_sensitivity import verify_primary


class FollowupTests(TestCase):
    @given(misses=st.integers(0, 30), shows=st.integers(0, 30), mean_tenths=st.integers(1, 9))
    def test_posterior_matches_exact_shrinkage(
        self, misses: int, shows: int, mean_tenths: int
    ) -> None:
        prior = mean_tenths / 10
        appointments = shows + misses
        score = bayesian_no_show(appointments, misses, prior)
        self.assertAlmostEqual(score, float(Fraction(misses + mean_tenths, appointments + 10)))
        if appointments:
            raw = misses / appointments
            self.assertLessEqual(min(prior, raw), score)
            self.assertGreaterEqual(max(prior, raw), score)
        else:
            self.assertAlmostEqual(prior, score)

    def test_strata_keep_fixed_rows_and_each_methods_squared_errors(self) -> None:
        target = np.asarray([1, 0, 1, 1], dtype=np.int64)
        prior = np.asarray([2, 1, 0, 0], dtype=np.int64)
        raw_key = ("main", "logistic", "raw")
        predictions = {
            BAYES_KEY: np.asarray([0.9, 0.2, 0.25, 0.25]),
            raw_key: np.asarray([0.5, 0.5, 0.5, 0.5]),
        }
        rows = strata(target, prior, predictions)
        self.assertEqual(len(rows), 4)
        self.assertEqual([x["no_show_rate"] for x in rows], [1.0, 1.0, 0.5, 0.5])
        self.assertEqual([x["rows"] for x in rows], [2, 2, 2, 2])
        self.assertEqual([x["share_of_test_rows"] for x in rows], [0.5] * 4)
        for row, expected in zip(rows, (0.5625, 0.25, 0.025, 0.25), strict=True):
            self.assertAlmostEqual(row["brier"], expected)

    def test_altered_v1_score_blocks_exploration(self) -> None:
        group, method, stage = key = ("main", "logistic", "raw")
        metrics = [{"group": group, "method": method, "stage": stage, "brier": "0.25"}]
        target = np.asarray([0, 1], dtype=np.int64)
        verify_brier(metrics, target, {key: np.asarray([0.5, 0.5])})
        with self.assertRaisesRegex(ValueError, "Brier score differs"):
            verify_brier(metrics, target, {key: np.asarray([0.75, 0.5])})

    @given(misses=st.integers(0, 30), shows=st.integers(0, 30), strength=st.sampled_from([5, 20]))
    def test_alternate_strengths_match_exact_posterior(
        self, misses: int, shows: int, strength: int
    ) -> None:
        prior = Fraction(3, 10)
        expected = (misses + strength * prior) / (misses + shows + strength)
        observed = bayesian_no_show(misses + shows, misses, float(prior), strength=strength)
        self.assertAlmostEqual(observed, float(expected))

    def test_appendix_detects_a_change_in_primary_metrics(self) -> None:
        published = [{"method": "beta_binomial", "brier": "0.194"}]
        verify_primary([{"method": "beta_binomial", "brier": 0.194}], published)
        with self.assertRaisesRegex(ValueError, "Strength 10 differs"):
            verify_primary([{"method": "beta_binomial", "brier": 0.195}], published)
