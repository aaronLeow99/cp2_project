from datetime import UTC, datetime, timedelta
from unittest import TestCase
from uuid import UUID

from research.rq1 import model
from research.rq1.replay_v2 import LevelReplay, level_fit


class ReplayV2Tests(TestCase):
    def test_only_reported_levels_at_or_before_the_request_are_visible(self) -> None:
        now = datetime(2026, 3, 1, tzinfo=UTC)
        area, venue, category, guest, host = (UUID(int=i) for i in range(1, 6))
        previous, target, later = (UUID(int=i) for i in range(6, 9))

        def activity(id_: UUID, start_hour: int) -> model.Activity:
            return model.Activity(
                id_,
                category,
                venue,
                host,
                now - timedelta(days=1),
                now + timedelta(hours=start_hour),
                now + timedelta(hours=start_hour + 1),
                1,
                8,
                3,
                0,
                0,
                0,
                True,
            )

        before = model.Request(UUID(int=9), guest, now - timedelta(seconds=1))
        at = model.Request(UUID(int=10), guest, now)
        after = model.Request(UUID(int=11), guest, now + timedelta(seconds=1))
        observed = model.Observed(
            seed=1,
            categories=(category,),
            areas=(model.Area(area, 0.0, 0.0),),
            venues=(model.Venue(venue, area, None),),
            users=tuple(
                model.User(user, now - timedelta(days=2), 10, area, (category,), (), frozenset())
                for user in (guest, host)
            ),
            activities=(activity(previous, 1), activity(target, 3), activity(later, 5)),
            events=(
                model.Event(now, model.CONFIRMED, guest, previous, "intermediate"),
                model.Event(after.at, model.WAITLISTED, guest, later, "advanced"),
            ),
            requests=(before, at, after),
        )
        replay = LevelReplay(
            observed, {previous: "intermediate", target: "advanced", later: "all_levels"}
        )
        before_context, _ = replay.inputs(replay.snapshot(before))
        at_context, choices = replay.inputs(replay.snapshot(at))
        after_context, _ = replay.inputs(replay.snapshot(after))

        self.assertEqual(before_context.last_levels, {})
        self.assertEqual(at_context.last_levels, {category: "intermediate"})
        self.assertEqual(after_context.last_levels, {category: "advanced"})
        self.assertEqual({item.activity_id for item in choices}, {target, later})
        self.assertEqual({item.activity_id: item.level for item in choices}[target], "advanced")

    def test_level_signal_has_no_value_without_a_comparable_pair(self) -> None:
        self.assertEqual(level_fit("beginner", "beginner"), 1.0)
        self.assertEqual(level_fit("intermediate", "beginner"), 0.5)
        self.assertEqual(level_fit("advanced", "beginner"), 0.0)
        self.assertIsNone(level_fit(None, "beginner"))
        self.assertIsNone(level_fit("beginner", "all_levels"))
