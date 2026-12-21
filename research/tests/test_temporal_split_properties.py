"""Property checks for temporal partitions and source availability boundaries."""

from datetime import UTC, date, datetime, timedelta
from unittest import TestCase

from hypothesis import given, settings
from hypothesis import strategies as st

from research.pipelines.synthetic_asof import LabelEvent, latest
from research.pipelines.temporal_split import PARTITIONS, split_by_date

START_DAY = date(2016, 5, 1)
CUTOFF = datetime(2025, 1, 10, 18, tzinfo=UTC)


class TemporalProperties(TestCase):
    @settings(derandomize=True)
    @given(st.sets(st.integers(0, 365), min_size=4, max_size=40))
    def test_partition_covers_days_in_order(self, offsets: set[int]) -> None:
        days = [START_DAY + timedelta(days=offset) for offset in sorted(offsets)]
        split = split_by_date(reversed(days + days))
        self.assertEqual([day for fold in PARTITIONS for day in split.dates[fold]], days)
        self.assertEqual(split, split_by_date(days))
        self.assertTrue(all(split.dates[fold] for fold in PARTITIONS))

    @settings(derandomize=True)
    @given(st.sets(st.integers(-100, 100), min_size=1, max_size=15))
    def test_inv10_future_revisions_do_not_change_as_of_label(self, offsets: set[int]) -> None:
        label = LabelEvent("fictional", CUTOFF, "attended", "organiser")
        timeline = [label]
        for offset in sorted(offsets - {0}):
            timeline.append(
                LabelEvent("fictional", CUTOFF + timedelta(seconds=offset), "no_show", "organiser")
            )
        timeline.sort(key=lambda event: event.known_at)
        prefix = [event for event in timeline if event.known_at <= CUTOFF]
        self.assertEqual(latest(timeline, CUTOFF), label)
        self.assertEqual(
            latest(timeline, CUTOFF, inclusive=False),
            latest(prefix, CUTOFF, inclusive=False),
        )
