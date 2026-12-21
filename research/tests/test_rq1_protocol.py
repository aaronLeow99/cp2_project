"""T-6.08 protocol checks: point-in-time snapshots, masks, labels, metrics and folds."""

import ast
import dataclasses
from datetime import UTC, datetime, timedelta
from fractions import Fraction
from itertools import combinations, permutations
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from uuid import UUID

import numpy as np
from hypothesis import assume, given, settings
from hypothesis import strategies as st
from research.rq1 import model as m
from research.rq1.config import (
    LABEL_WINDOW,
    REQUEST_DAYS,
    SimConfig,
    day_start,
    fold_days,
    fold_end,
)
from research.rq1.evaluate import (
    METHODS,
    matured,
    observed_checksum,
    prepare,
    records,
    score_request,
    snapshots_for,
    support,
)
from research.rq1.labels import attribute
from research.rq1.metrics import category_coverage, intra_list_diversity, ndcg_at_k, recall_at_k
from research.rq1.replay import Replay
from research.rq1.run import evaluate
from research.rq1.signals import grid
from research.rq1.simulator import simulate
from research.rq1.stats import interval, user_totals

from gatherx.ml.recommend.ranker import Candidate
from gatherx.ml.recommend.weighted import mmr_order

T0 = datetime(2026, 3, 2, 12, tzinfo=UTC)
SMALL = SimConfig(users=60, activities=60, outside_utility=3.0)


def uid(number: int) -> UUID:
    return UUID(int=number)


CAT1, CAT2 = uid(1001), uid(1002)
AREA0, AREA1 = uid(2001), uid(2002)
VENUE_POINT, VENUE_CENTROID, VENUE_FAR = uid(3001), uid(3002), uid(3003)
ME, HOST, OTHER = uid(4001), uid(4002), uid(4003)


def activity(
    number: int,
    *,
    hours: float = 48,
    venue: UUID = VENUE_POINT,
    host: UUID = HOST,
    category: UUID = CAT1,
    maximum: int = 6,
    waitlist: int = 2,
    skills: tuple[int, int] = (1, 5),
    public: bool = True,
    duration: float = 2,
) -> m.Activity:
    start = T0 + timedelta(hours=hours)
    return m.Activity(
        id=uid(5000 + number),
        category_id=category,
        venue_id=venue,
        host_id=host,
        published_at=T0 - timedelta(days=3),
        starts_at=start,
        ends_at=start + timedelta(hours=duration),
        min_players=2,
        max_players=maximum,
        waitlist_capacity=waitlist,
        skill_min=skills[0],
        skill_max=skills[1],
        fee_minor_units=0,
        public=public,
    )


def world(
    activities: list[m.Activity],
    events: list[m.Event] | None = None,
    requests: list[m.Request] | None = None,
    blocked: frozenset[UUID] = frozenset(),
    radius: float = 10,
) -> m.Observed:
    seats = [m.Event(a.published_at, m.CONFIRMED, a.host_id, a.id, "host") for a in activities]
    users = tuple(
        m.User(
            user,
            T0 - timedelta(days=30),
            radius,
            AREA0,
            (CAT1,),
            ((CAT1, 3),),
            blocked if user == ME else frozenset(),
        )
        for user in (ME, HOST, OTHER)
    )
    return m.Observed(
        seed=0,
        categories=(CAT1, CAT2),
        areas=(m.Area(AREA0, 0.0, 0.0), m.Area(AREA1, 50.0, 0.0)),
        venues=(
            m.Venue(VENUE_POINT, AREA0, (3.0, 4.0)),
            m.Venue(VENUE_CENTROID, AREA0, None),
            m.Venue(VENUE_FAR, AREA1, (50.0, 0.0)),
        ),
        users=users,
        activities=tuple(activities),
        events=tuple(sorted([*seats, *(events or [])], key=lambda e: e.at)),
        requests=tuple(requests or [m.Request(uid(6001), ME, T0)]),
    )


def candidate_ids(observed: m.Observed, request: m.Request | None = None) -> set[UUID]:
    snapshot = Replay(observed).snapshot(request or observed.requests[0])
    return {c.activity_id for c in snapshot.candidates}


def confirm(user: UUID, act: m.Activity, at: datetime, value: m.Value = None) -> m.Event:
    return m.Event(at, m.CONFIRMED, user, act.id, value)


class MaskTests(TestCase):
    def test_a_plain_activity_is_a_candidate_and_distance_uses_the_venue_point(self) -> None:
        plain = activity(1)
        snapshot = Replay(world([plain])).snapshot(m.Request(uid(6001), ME, T0))
        self.assertEqual([c.activity_id for c in snapshot.candidates], [plain.id])
        self.assertAlmostEqual(snapshot.evidence[plain.id].distance_km, 5.0)
        self.assertEqual(snapshot.evidence[plain.id].members, 0)

    def test_venue_without_a_point_uses_its_area_centroid(self) -> None:
        near = activity(1, venue=VENUE_CENTROID)
        snapshot = Replay(world([near])).snapshot(m.Request(uid(6001), ME, T0))
        self.assertAlmostEqual(snapshot.evidence[near.id].distance_km, 0.0)

    def test_each_section_11_exclusion_removes_the_activity(self) -> None:
        full = activity(4, maximum=2, waitlist=0)
        joined = activity(5)
        overlap = activity(6, hours=48.5)
        blocked = activity(7, host=OTHER)
        cases = {
            "private": activity(1, public=False),
            "started": activity(2, hours=-1),
            "radius": activity(3, venue=VENUE_FAR),
            "full without waitlist": full,
            "already joined": joined,
            "overlaps a confirmed seat": overlap,
            "blocked host": blocked,
            "skill range": activity(8, skills=(4, 5)),
            "hosted by the user": activity(9, host=ME),
            "cancelled": activity(10),
        }
        events = [
            confirm(OTHER, full, T0 - timedelta(hours=2)),
            confirm(ME, joined, T0 - timedelta(hours=1)),
            confirm(ME, activity(0, hours=48), T0 - timedelta(hours=1)),
            m.Event(T0 - timedelta(hours=1), m.ACTIVITY_CANCELLED, None, cases["cancelled"].id),
        ]
        keep = activity(11, hours=100)
        everything = [activity(0, hours=48), *cases.values(), keep]
        observed = world(everything, events, blocked=frozenset({OTHER}))
        # activity 6 overlaps the confirmed seat in activity 0, which is not listed in `cases`
        self.assertEqual(candidate_ids(observed), {keep.id})
        for reason, blocked_one in cases.items():
            self.assertNotIn(blocked_one.id, candidate_ids(observed), reason)

    def test_withdrawn_and_waitlisted_activities_are_not_offered_again(self) -> None:
        later, waited = activity(1), activity(2, maximum=2, waitlist=2)
        events = [
            confirm(ME, later, T0 - timedelta(hours=3)),
            m.Event(T0 - timedelta(hours=2), m.WITHDRAWN, ME, later.id),
            confirm(OTHER, waited, T0 - timedelta(hours=3)),
            m.Event(T0 - timedelta(hours=2), m.WAITLISTED, ME, waited.id),
        ]
        self.assertEqual(candidate_ids(world([later, waited], events)), set())

    def test_a_full_activity_with_waitlist_room_stays_a_candidate(self) -> None:
        full = activity(1, maximum=2, waitlist=1)
        events = [confirm(OTHER, full, T0 - timedelta(hours=2))]
        self.assertEqual(candidate_ids(world([full], events)), {full.id})

    def test_popularity_counts_distinct_non_host_members(self) -> None:
        act = activity(1)
        events = [confirm(OTHER, act, T0 - timedelta(hours=2))]
        snapshot = Replay(world([act], events)).snapshot(m.Request(uid(6001), ME, T0))
        self.assertEqual(snapshot.evidence[act.id].members, 1)
        self.assertEqual(snapshot.candidates[0].occupied, 2)  # the host seat counts as occupied


class PointInTimeTests(TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.observed = simulate(11, SMALL)
        cls.sample = cls.observed.requests[200::400]

    def digest(self, observed: m.Observed, request: m.Request) -> str:
        return Replay(observed).snapshot(request).digest

    def test_inv10_future_events_cannot_change_a_snapshot(self) -> None:
        observed = self.observed
        for request in self.sample:
            before = [e for e in observed.events if e.at <= request.at]
            after = request.at + timedelta(microseconds=1)
            acts = [a for a in observed.activities if a.starts_at > request.at][:5]
            future = [
                *(confirm(u.id, a, after) for a in acts for u in observed.users[:4]),
                *(m.Event(after, m.ACTIVITY_CANCELLED, None, a.id) for a in acts),
                *(m.Event(after, m.CAPACITY, None, a.id, 1) for a in acts),
                m.Event(after, m.PINS, request.user_id, None, (observed.categories[0],)),
                m.Event(after, m.MOVED, request.user_id, None, observed.areas[0].id),
                *(
                    m.Event(after, m.ATTENDANCE, u.id, acts[0].id, "no_show")
                    for u in observed.users
                ),
            ]
            truncated = dataclasses.replace(observed, events=tuple(before))
            mutated = dataclasses.replace(
                observed, events=tuple(sorted([*observed.events, *future], key=lambda e: e.at))
            )
            expected = self.digest(truncated, request)
            self.assertEqual(self.digest(observed, request), expected)
            self.assertEqual(self.digest(mutated, request), expected)

    def test_inv10_an_event_exactly_at_the_request_time_is_visible_and_one_microsecond_later_is_not(
        self,
    ) -> None:
        act = activity(1)
        base = world([act])
        request = base.requests[0]
        for offset, members in ((timedelta(0), 1), (timedelta(microseconds=1), 0)):
            observed = dataclasses.replace(
                base, events=(*base.events, confirm(OTHER, act, T0 + offset))
            )
            snapshot = Replay(observed).snapshot(request)
            self.assertEqual(snapshot.evidence[act.id].members, members)

    def test_one_forward_sweep_matches_a_fresh_replay_for_every_sampled_request(self) -> None:
        replay = Replay(self.observed)
        sample = {r.id for r in self.sample}
        for request in self.observed.requests:
            if request.id in sample:
                self.assertEqual(
                    replay.snapshot(request).digest, Replay(self.observed).snapshot(request).digest
                )
            else:
                replay.advance(request.at)

    def test_the_replay_refuses_to_move_backwards(self) -> None:
        replay = Replay(self.observed)
        replay.advance(self.observed.requests[10].at)
        with self.assertRaises(ValueError):
            replay.advance(self.observed.requests[0].at)

    def test_the_same_seed_reproduces_the_world_and_other_seeds_differ(self) -> None:
        again = simulate(11, SMALL)
        self.assertEqual(observed_checksum(again), observed_checksum(self.observed))
        self.assertNotEqual(observed_checksum(simulate(12, SMALL)), observed_checksum(again))


class SimulatorIndependenceTests(TestCase):
    ROOT = Path(__file__).resolve().parents[1] / "rq1"

    def test_the_simulator_imports_no_ranker_signal_or_replay_code(self) -> None:
        tree = ast.parse((self.ROOT / "simulator.py").read_text(encoding="utf-8"))
        imported = {
            name
            for node in ast.walk(tree)
            for name in (
                [alias.name for alias in node.names]
                if isinstance(node, ast.Import)
                else [node.module or ""]
                if isinstance(node, ast.ImportFrom)
                else []
            )
        }
        forbidden = (
            "gatherx",
            "research.rq1.signals",
            "research.rq1.replay",
            "research.rq1.evaluate",
        )
        self.assertFalse([name for name in imported if name.startswith(forbidden)], imported)

    def test_observed_records_carry_no_latent_preference(self) -> None:
        names = {
            field.name
            for cls in (m.Area, m.Venue, m.User, m.Activity, m.Event, m.Request, m.Observed)
            for field in dataclasses.fields(cls)
        }
        banned = {"taste", "vibe", "utility", "latent", "friends", "reliability", "skill", "level"}
        self.assertFalse(names & banned)


class LabelTests(TestCase):
    def setUp(self) -> None:
        self.acts = [activity(n, hours=100 + n) for n in range(1, 6)]
        self.requests = [
            m.Request(uid(7001), ME, T0),
            m.Request(uid(7002), ME, T0 + timedelta(hours=10)),
            m.Request(uid(7003), ME, T0 + timedelta(hours=40)),
        ]

    def labels(self, events: list[m.Event], index: dict[UUID, set[int]]):
        observed = world(self.acts, events, self.requests)
        candidates = {
            r.id: frozenset(self.acts[n - 1].id for n in index.get(r.id, set()))
            for r in self.requests
        }
        return attribute(observed, candidates)

    def test_a_confirmation_goes_to_the_latest_eligible_request_once(self) -> None:
        events = [confirm(ME, self.acts[0], T0 + timedelta(hours=12))]
        labels = self.labels(events, {uid(7001): {1}, uid(7002): {1}, uid(7003): {1}})
        self.assertEqual(labels[uid(7002)].positives, {self.acts[0].id})
        self.assertEqual(labels[uid(7001)].positives, frozenset())
        self.assertEqual(labels[uid(7003)].positives, frozenset())

    def test_it_skips_a_later_request_whose_snapshot_lacks_the_activity(self) -> None:
        events = [confirm(ME, self.acts[0], T0 + timedelta(hours=12))]
        labels = self.labels(events, {uid(7001): {1}, uid(7002): set()})
        self.assertEqual(labels[uid(7001)].positives, {self.acts[0].id})
        self.assertEqual(labels[uid(7002)].outside, 0)

    def test_the_window_includes_exactly_24_hours_and_excludes_the_request_instant(self) -> None:
        on_edge = confirm(ME, self.acts[0], T0 + LABEL_WINDOW)
        past_edge = confirm(ME, self.acts[1], T0 + LABEL_WINDOW + timedelta(seconds=1))
        instant = confirm(ME, self.acts[2], T0)
        labels = self.labels(
            [on_edge, past_edge, instant], {uid(7001): {1, 2, 3}, uid(7002): set()}
        )
        self.assertEqual(labels[uid(7001)].positives, {self.acts[0].id})
        self.assertEqual(labels[uid(7002)].outside, 1)  # activity 2, latest request in its window

    def test_waitlist_host_seat_prior_confirmation_and_withdrawal_are_not_positives(self) -> None:
        events = [
            m.Event(T0 + timedelta(hours=1), m.WAITLISTED, ME, self.acts[0].id),
            confirm(HOST, self.acts[1], T0 + timedelta(hours=1)),
            confirm(ME, self.acts[2], T0 - timedelta(hours=1)),
            m.Event(T0 + timedelta(hours=2), m.WITHDRAWN, ME, self.acts[2].id),
        ]
        labels = self.labels(events, {uid(7001): {1, 2, 3}})
        self.assertEqual(labels[uid(7001)].positives, frozenset())

    def test_a_later_withdrawal_keeps_the_positive_and_verified_needs_attended(self) -> None:
        events = [
            confirm(ME, self.acts[0], T0 + timedelta(hours=1)),
            confirm(ME, self.acts[1], T0 + timedelta(hours=1)),
            confirm(ME, self.acts[2], T0 + timedelta(hours=1)),
            m.Event(T0 + timedelta(hours=2), m.WITHDRAWN, ME, self.acts[0].id),
            m.Event(T0 + timedelta(days=9), m.ATTENDANCE, ME, self.acts[1].id, "attended"),
            m.Event(T0 + timedelta(days=9), m.ATTENDANCE, ME, self.acts[2].id, "unknown"),
        ]
        labels = self.labels(events, {uid(7001): {1, 2, 3}})[uid(7001)]
        self.assertEqual(labels.positives, {a.id for a in self.acts[:3]})
        self.assertEqual(labels.verified, {self.acts[1].id})

    def test_a_correction_after_the_request_never_changes_primary_labels(self) -> None:
        base = [confirm(ME, self.acts[0], T0 + timedelta(hours=1))]
        fixed = [
            *base,
            m.Event(T0 + timedelta(days=30), m.ATTENDANCE, ME, self.acts[0].id, "no_show"),
        ]
        first = self.labels(base, {uid(7001): {1}})[uid(7001)]
        second = self.labels(fixed, {uid(7001): {1}})[uid(7001)]
        self.assertEqual(first.positives, second.positives)
        self.assertEqual(second.verified, frozenset())


class FoldTests(TestCase):
    def test_folds_are_whole_days_in_a_60_20_20_split_and_cover_every_request_day(self) -> None:
        days = fold_days()
        self.assertEqual([len(r) for r in days.values()], [72, 24, 24])
        self.assertEqual([d for r in days.values() for d in r], list(range(REQUEST_DAYS)))
        self.assertEqual(fold_end("development"), day_start(72))
        self.assertEqual(fold_end("validation"), day_start(96))
        self.assertEqual(fold_end("test"), day_start(REQUEST_DAYS + 2))

    def test_labels_are_matured_before_the_next_fold_and_the_test_fold_has_a_follow_up(
        self,
    ) -> None:
        prepared = prepare(21, SMALL)
        for fold in ("development", "validation", "test"):
            kept = matured(prepared, fold)
            self.assertTrue(all(r.at + LABEL_WINDOW <= fold_end(fold) for r in kept))
            late = [
                r
                for r in prepared.observed.requests
                if prepared.folds[r.id] == fold and r not in kept
            ]
            self.assertTrue(all(r.at + LABEL_WINDOW > fold_end(fold) for r in late))
        self.assertEqual(
            len(matured(prepared, "test")),
            sum(prepared.folds[r.id] == "test" for r in prepared.observed.requests),
        )
        counts = support(prepared, "development")
        self.assertEqual(counts["matured"] + counts["truncated_window"], counts["requests"])
        self.assertEqual(counts["nonempty"] + counts["empty_inventory"], counts["matured"])

    def test_every_method_ranks_the_identical_frozen_candidate_set(self) -> None:
        prepared = prepare(22, SMALL)
        rules = grid()[0]
        wanted = {r.id for r in matured(prepared, "development") if prepared.counts[r.id] > 0}
        checked = 0
        for snapshot in snapshots_for(prepared, set(list(wanted)[:150])):
            scores = score_request(snapshot, prepared.labels[snapshot.request.id], rules)
            self.assertEqual(tuple(scores), METHODS)
            checked += 1
        self.assertGreater(checked, 50)
        done = records(prepared, "development", rules)
        self.assertEqual(len(done), len(wanted))


class MetricTests(TestCase):
    def test_ndcg_and_recall_match_brute_force_for_every_small_case(self) -> None:
        for size in range(1, 6):
            items = list(range(size))
            for count in range(1, size + 1):
                for positives in combinations(items, count):
                    for k in (1, 3, 10):

                        def gains(order: tuple[int, ...], k: int = k, positives=positives) -> float:
                            return sum(
                                (item in positives) / np.log2(rank + 2)
                                for rank, item in enumerate(order[:k])
                            )

                        ideal = max(gains(order) for order in permutations(items))
                        for order in permutations(items):
                            as_ids = [uid(i) for i in order]
                            wanted = {uid(i) for i in positives}
                            self.assertAlmostEqual(
                                ndcg_at_k(as_ids, wanted, k), gains(order) / ideal, places=12
                            )
                            self.assertAlmostEqual(
                                recall_at_k(as_ids, wanted, k),
                                len(set(order[:k]) & set(positives)) / len(positives),
                            )

    def test_metrics_need_a_positive(self) -> None:
        with self.assertRaises(ValueError):
            ndcg_at_k([uid(1)], set(), 10)
        with self.assertRaises(ValueError):
            recall_at_k([uid(1)], set(), 10)

    def candidate(self, number: int, category: UUID, venue: UUID, hours: float) -> Candidate:
        a = activity(number, hours=hours, category=category, venue=venue)
        return Candidate(
            a.id, category, venue, AREA0, a.starts_at, a.ends_at, 2, 6, 0, 0, 1, 5, 0, 0
        )

    def test_coverage_and_diversity_on_a_tiny_list(self) -> None:
        first = self.candidate(1, CAT1, VENUE_POINT, 10)
        twin = self.candidate(2, CAT1, VENUE_POINT, 11)
        other = self.candidate(3, CAT2, VENUE_CENTROID, 50)
        self.assertAlmostEqual(category_coverage([first, twin], [first, twin, other]), 0.5)
        self.assertAlmostEqual(category_coverage([first, other], [first, twin, other]), 1.0)
        self.assertAlmostEqual(intra_list_diversity([first, twin]), 0.0)
        self.assertAlmostEqual(intra_list_diversity([first, other]), 1.0)
        self.assertAlmostEqual(intra_list_diversity([first, twin, other]), 2 / 3)


class MmrPropertyTests(TestCase):
    ITEMS = st.lists(
        st.tuples(st.integers(0, 2), st.integers(0, 1), st.integers(0, 8), st.integers(0, 20)),
        min_size=1,
        max_size=7,
    )

    @staticmethod
    def build(items: list[tuple[int, int, int, int]]) -> tuple[list[Candidate], dict[UUID, float]]:
        out, rel = [], {}
        for number, (category, venue, hour, relevance) in enumerate(items):
            act = activity(number, hours=hour, category=uid(category), venue=uid(venue))
            out.append(
                Candidate(
                    act.id,
                    uid(category),
                    uid(venue),
                    AREA0,
                    act.starts_at,
                    act.ends_at,
                    2,
                    6,
                    0,
                    0,
                    1,
                    5,
                    0,
                    0,
                )
            )
            rel[act.id] = relevance / 20
        return out, rel

    @settings(derandomize=True, max_examples=200)
    @given(ITEMS, st.randoms(use_true_random=False))
    def test_order_is_independent_of_input_order_and_a_permutation_of_the_input(
        self, items, rnd
    ) -> None:
        candidates, rel = self.build(items)
        shuffled = candidates[:]
        rnd.shuffle(shuffled)
        first = [c.activity_id for c, _ in mmr_order(candidates, rel, 0.7)]
        self.assertEqual(first, [c.activity_id for c, _ in mmr_order(shuffled, rel, 0.7)])
        self.assertEqual(sorted(first), sorted(c.activity_id for c in candidates))

    @settings(derandomize=True, max_examples=200)
    @given(ITEMS)
    def test_the_first_pick_is_most_relevant_and_scores_never_rise(self, items) -> None:
        candidates, rel = self.build(items)
        order = mmr_order(candidates, rel, 0.7)
        best = max(rel.values())
        self.assertEqual(rel[order[0][0].activity_id], best)
        scores = [score for _, score in order]
        self.assertTrue(all(a >= b - 1e-12 for a, b in zip(scores, scores[1:], strict=False)))

    @settings(derandomize=True, max_examples=200)
    @given(ITEMS)
    def test_exact_arithmetic_oracle_agrees_when_no_step_is_tied(self, items) -> None:
        candidates, rel = self.build(items)
        lam = Fraction(7, 10)
        weights = (Fraction(3, 5), Fraction(1, 5), Fraction(1, 5))

        def sim(a: Candidate, b: Candidate) -> Fraction:
            return (
                weights[0] * (a.category_id == b.category_id)
                + weights[1] * (a.venue_id == b.venue_id)
                + weights[2] * (abs(a.starts_at - b.starts_at) <= timedelta(hours=3))
            )

        exact = {c.activity_id: Fraction(round(rel[c.activity_id] * 20), 20) for c in candidates}
        chosen: list[Candidate] = []
        pool = candidates[:]
        while pool:
            scored = [
                (
                    lam * exact[c.activity_id]
                    - (1 - lam) * max((sim(c, s) for s in chosen), default=0),
                    c,
                )
                for c in pool
            ]
            top = max(score for score, _ in scored)
            leaders = [c for score, c in scored if score == top]
            assume(len(leaders) == 1)
            chosen.append(leaders[0])
            pool.remove(leaders[0])
        self.assertEqual(
            [c.activity_id for c, _ in mmr_order(candidates, rel, 0.7)],
            [c.activity_id for c in chosen],
        )

    @settings(derandomize=True, max_examples=100)
    @given(ITEMS)
    def test_lambda_one_is_the_relevance_order(self, items) -> None:
        candidates, rel = self.build(items)
        expected = sorted(
            candidates, key=lambda c: (-rel[c.activity_id], c.starts_at, c.activity_id)
        )
        self.assertEqual(
            [c.activity_id for c, _ in mmr_order(candidates, rel, 1.0)],
            [c.activity_id for c in expected],
        )


class StatsAndGuardTests(TestCase):
    def test_interval_is_reproducible_and_the_pooled_estimate_weights_requests_equally(
        self,
    ) -> None:
        users = [uid(n) for n in range(30)]
        sums = {
            1: (np.arange(30, dtype=float), np.ones(30)),
            2: (np.full(30, 5.0), np.full(30, 2.0)),
        }
        first, second = interval(sums, draws=500, seed=3), interval(sums, draws=500, seed=3)
        self.assertEqual(first, second)
        point, low, high = first["pooled"]
        self.assertAlmostEqual(point, (np.arange(30).sum() + 150) / (30 + 60))
        self.assertLessEqual(low, point)
        self.assertGreaterEqual(high, point)
        self.assertEqual(set(first), {"seed:1", "seed:2", "pooled"})
        self.assertEqual(len(users), 30)

    def test_user_totals_skip_missing_values(self) -> None:
        users = [uid(1), uid(2)]
        recs = [self.record(uid(1), 0.5), self.record(uid(1), None), self.record(uid(2), 1.0)]
        sums, counts = user_totals(users, recs, lambda r: r.scores["a"].ndcg)
        self.assertEqual((sums.tolist(), counts.tolist()), ([0.5, 1.0], [1.0, 1.0]))

    @staticmethod
    def record(user: UUID, value: float | None):
        from research.rq1.evaluate import Record, Score

        return Record(0, "test", user, uid(9), 1, (), 0, 0, 0, {"a": Score(ndcg=value)})

    def test_the_test_fold_cannot_be_evaluated_twice(self) -> None:
        with TemporaryDirectory() as folder:
            work = Path(folder) / "work"
            work.mkdir()
            (work / "evaluation.started").touch()
            with self.assertRaises(ValueError):
                evaluate(Path(folder) / "freeze", work, Path(folder) / "output")
