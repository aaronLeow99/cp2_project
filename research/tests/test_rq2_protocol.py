"""Check offline calibration, paired bootstrap and the holdout guard."""

import csv
from datetime import date
from itertools import product
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

import numpy as np
from hypothesis import given, settings
from hypothesis import strategies as st

from research.pipelines.kaggle_asof import Example, KaggleSupplement, MainFeatures
from research.rq2.evaluation import DateBootstrap, reliability, scores
from research.rq2.models import (
    GROUPS,
    PARAMETERS,
    calibrate,
    calibration_method,
    feature_rows,
    fit_group,
)
from research.rq2.publish import BASELINES, publish
from research.rq2.run import claim_test


class ProtocolTests(TestCase):
    def test_summary_and_figure_cover_all_prespecified_comparisons(self) -> None:
        target = np.array([0, 1, 0, 1])
        dates = [date(2025, 1, 1)] * 2 + [date(2025, 1, 2)] * 2
        values = np.array([0.2, 0.7, 0.3, 0.9])
        predictions = {
            (group, model, stage): values
            for group, model, stage in product(GROUPS, PARAMETERS, ("raw", "calibrated"))
        }
        predictions.update({("shared", name, "baseline"): np.full(4, 0.5) for name in BASELINES})
        with TemporaryDirectory() as folder:
            output = Path(folder) / "aggregate"
            publish(output, target, dates, predictions)
            with (output / "metrics.csv").open(newline="", encoding="utf-8") as handle:
                self.assertEqual(len(list(csv.DictReader(handle))), 14)
            with (output / "paired-brier.csv").open(newline="", encoding="utf-8") as handle:
                contrasts = list(csv.DictReader(handle))
            self.assertEqual(len(contrasts), 15)
            self.assertGreater(float(contrasts[0]["gain"]), 0)
            self.assertIn("<svg", (output / "calibration.svg").read_text(encoding="utf-8"))

    def test_calibration_policy_at_threshold(self) -> None:
        self.assertEqual(calibration_method(np.array([0] * 4_500 + [1] * 500)), "isotonic")
        self.assertEqual(calibration_method(np.array([0] * 4_501 + [1] * 499)), "platt")
        self.assertEqual(calibration_method(np.array([0] * 4_499 + [1] * 500)), "platt")
        with self.assertRaises(ValueError):
            calibration_method(np.zeros(5_000, dtype=np.int64))

    def test_calibrators_stay_monotonic_and_handle_extremes(self) -> None:
        raw = np.array([0.1, 0.2, 0.8, 0.9])
        target = np.array([0, 0, 1, 1])
        for method in ("isotonic", "platt"):
            values = calibrate(raw, target, method).apply(np.array([0, 0.5, 1]))
            self.assertTrue(np.all((0 <= values) & (values <= 1)))
            self.assertTrue(np.all(np.diff(values) >= 0))

    def test_inv10_encoder_vocabulary_excludes_held_out_categories(self) -> None:
        def row(index: int, area: str) -> Example:
            return Example(
                str(index),
                date(2025, 1, 1),
                "train",
                MainFeatures(index + 1, index % 7, index % 7, 0, 0),
                KaggleSupplement("F", None, area, False, False, False, False, 0),
                index % 2 == 0,
                0.5,
                0.5,
            )

        train = [row(index, "training") for index in range(60)]
        calibration = [row(index, "calibration") for index in range(12)]
        fitted = fit_group(train, calibration, "supplemental", "platt")
        for model in fitted.values():
            names = model.encoder.get_feature_names_out()
            self.assertIn("neighbourhood=training", names)
            self.assertNotIn("neighbourhood=calibration", names)
            raw, adjusted = model.predict(feature_rows([row(10, "held out")], "supplemental"))
            self.assertEqual(raw.shape, (1,))
            self.assertEqual(adjusted.shape, (1,))
            self.assertNotIn("neighbourhood=held out", names)

    def test_inv10_frozen_bundle_can_claim_test_once(self) -> None:
        with TemporaryDirectory() as work:
            claim_test(Path(work))
            with self.assertRaisesRegex(ValueError, "already entered"):
                claim_test(Path(work))

    def test_date_block_interval_matches_exhaustive_resampling(self) -> None:
        # Three observations on the first day and one on the second.
        dates = [date(2025, 1, 1)] * 3 + [date(2025, 1, 2)]
        membership = DateBootstrap.build(dates, draws=4).membership
        draws = list(product(range(2), repeat=2))
        multiplicities = np.array([np.bincount(draw, minlength=2) for draw in draws])
        bootstrap = DateBootstrap(membership, multiplicities, multiplicities @ np.array([3, 1]))
        values = np.array([0.1, 0.3, 0.5, -0.7])
        expected = [
            np.concatenate([values[membership == day] for day in draw]).mean() for draw in draws
        ]
        np.testing.assert_allclose(bootstrap.interval(values), np.percentile(expected, [2.5, 97.5]))

    @settings(derandomize=True)
    @given(st.lists(st.integers(0, 100), min_size=1, max_size=50))
    def test_reliability_bins_preserve_all_rows(self, ticks: list[int]) -> None:
        probability = np.asarray([0, 1, *(tick / 100 for tick in ticks)])
        target = np.asarray([0, 1, *(int(tick >= 50) for tick in ticks)])
        bins = reliability(target, probability)
        self.assertEqual(sum(row["count"] for row in bins), len(ticks) + 2)
        self.assertEqual(bins[-1]["bin"], 9)
        self.assertTrue(0 <= scores(target, probability, bins)["ece"] <= 1)
