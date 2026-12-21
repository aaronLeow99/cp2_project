"""Replay timestamped GatherX fixtures into independent T-24h and T-2h cohorts."""

from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Protocol

from research.pipelines.temporal_split import PARTITIONS, DateSplit, Partition, split_by_date

HORIZONS = (24, 2)
MYT = timezone(timedelta(hours=8))


@dataclass(frozen=True, slots=True)
class ActivityRevision:
    id: str
    known_at: datetime
    starts_at: datetime
    ends_at: datetime
    category: str
    min_players: int
    max_players: int
    fee_minor_units: int
    version: int = 1
    status: str = "published"


@dataclass(frozen=True, slots=True)
class RsvpEvent:
    id: str
    activity_id: str
    participant_id: str
    known_at: datetime
    status: str
    is_host: bool = False
    reason: str | None = None


@dataclass(frozen=True, slots=True)
class LabelEvent:
    rsvp_id: str
    known_at: datetime
    label: str
    source: str
    revision: int = 1

    @property
    def verified(self) -> bool:
        return self.source in ("checkin", "organiser") and self.label in ("attended", "no_show")


@dataclass(frozen=True, slots=True)
class Forecast:
    activity_id: str
    version: int
    known_at: datetime
    rain_probability: float


@dataclass(frozen=True, slots=True)
class Reminder:
    rsvp_id: str
    version: int
    known_at: datetime


@dataclass(frozen=True, slots=True)
class Distance:
    rsvp_id: str
    version: int
    known_at: datetime
    kilometers: float


@dataclass(frozen=True, slots=True)
class FeatureValues:
    prior_attended: int
    prior_no_shows: int
    reliability: float
    lead_hours: float
    prior_cancellations: int
    prior_late_cancellations: int
    category: str
    min_players: int
    max_players: int
    fee_minor_units: int
    local_weekday: int
    local_hour: int
    booked_seats: int
    reminder_sent: bool
    forecast_rain_probability: float | None
    distance_km: float | None


@dataclass(frozen=True, slots=True)
class Snapshot:
    booking_id: str
    activity: ActivityRevision
    horizon: int
    cutoff: datetime
    features: FeatureValues


@dataclass(frozen=True, slots=True)
class Sample:
    snapshot: Snapshot
    partition: Partition
    no_show: bool
    label_known_at: datetime


class Event(Protocol):
    @property
    def known_at(self) -> datetime: ...


def latest[T: Event](events: Sequence[T], cutoff: datetime, *, inclusive: bool = True) -> T | None:
    for event in reversed(events):
        if event.known_at < cutoff or (inclusive and event.known_at == cutoff):
            return event
    return None


def firing_times(
    versions: Sequence[ActivityRevision],
) -> dict[int, tuple[datetime, ActivityRevision]]:
    fired = {}
    for version in versions:
        if version.status != "published":
            continue
        for horizon in HORIZONS:
            cutoff = version.starts_at - timedelta(hours=horizon)
            if horizon not in fired and latest(versions, cutoff) == version:
                fired[horizon] = (cutoff, version)
    return fired


class SyntheticHistory:
    def __init__(
        self,
        activities: Iterable[ActivityRevision],
        bookings: Iterable[RsvpEvent],
        labels: Iterable[LabelEvent],
        *,
        forecasts: Iterable[Forecast] = (),
        reminders: Iterable[Reminder] = (),
        distances: Iterable[Distance] = (),
    ) -> None:
        self.activities: defaultdict[str, list[ActivityRevision]] = defaultdict(list)
        self.bookings: defaultdict[str, list[RsvpEvent]] = defaultdict(list)
        self.labels: defaultdict[str, list[LabelEvent]] = defaultdict(list)
        self.forecasts: defaultdict[tuple[str, int], list[Forecast]] = defaultdict(list)
        self.reminders: defaultdict[tuple[str, int], list[Reminder]] = defaultdict(list)
        self.distances: defaultdict[tuple[str, int], list[Distance]] = defaultdict(list)
        self.by_activity: defaultdict[str, list[str]] = defaultdict(list)
        self.by_participant: defaultdict[str, list[str]] = defaultdict(list)
        for revision in sorted(activities, key=lambda row: (row.known_at, row.version)):
            self.activities[revision.id].append(revision)
        for booking in sorted(bookings, key=lambda row: row.known_at):
            if booking.id not in self.bookings:
                self.by_activity[booking.activity_id].append(booking.id)
                self.by_participant[booking.participant_id].append(booking.id)
            self.bookings[booking.id].append(booking)
        # Resolve the newest revision that was actually available, even if an
        # older revision was delivered or replayed later.
        for label in sorted(labels, key=lambda row: (row.revision, row.known_at)):
            self.labels[label.rsvp_id].append(label)
        for forecast in sorted(forecasts, key=lambda row: row.known_at):
            self.forecasts[forecast.activity_id, forecast.version].append(forecast)
        for reminder in sorted(reminders, key=lambda row: row.known_at):
            self.reminders[reminder.rsvp_id, reminder.version].append(reminder)
        for distance in sorted(distances, key=lambda row: row.known_at):
            self.distances[distance.rsvp_id, distance.version].append(distance)

    def _past_outcomes(self, booking: RsvpEvent, cutoff: datetime) -> tuple[int, int, int, int]:
        attended = no_show = cancellations = late_cancellations = 0
        for prior_id in self.by_participant[booking.participant_id]:
            events = self.bookings[prior_id]
            original = events[0]
            if original.activity_id == booking.activity_id or original.is_host:
                continue
            activity = latest(self.activities[original.activity_id], cutoff)
            label = latest(self.labels.get(prior_id, ()), cutoff)
            seat = latest(events, activity.starts_at) if activity is not None else None
            if (
                activity is not None
                and activity.status in ("published", "completed")
                and activity.ends_at <= cutoff
                and seat is not None
                and seat.status == "confirmed"
                and label is not None
                and label.verified
            ):
                attended += label.label == "attended"
                no_show += label.label == "no_show"
            for previous, event in zip(events, events[1:]):
                if event.known_at > cutoff:
                    break
                if (
                    previous.status != "confirmed"
                    or event.status != "cancelled"
                    or event.reason == "removed_by_host"
                ):
                    continue
                scheduled = latest(self.activities[event.activity_id], event.known_at)
                if scheduled is not None and event.known_at < scheduled.starts_at:
                    cancellations += 1
                    late_cancellations += event.known_at >= scheduled.starts_at - timedelta(hours=2)
        return attended, no_show, cancellations, late_cancellations

    def snapshots(self) -> list[Snapshot]:
        result = []
        for activity_id, versions in sorted(self.activities.items()):
            for horizon, (cutoff, activity) in firing_times(versions).items():
                members = [
                    booking
                    for identifier in self.by_activity[activity_id]
                    if (booking := latest(self.bookings[identifier], cutoff)) is not None
                    and booking.status == "confirmed"
                ]
                for booking in members:
                    if booking.is_host:
                        continue
                    attended, no_show, cancelled, late = self._past_outcomes(booking, cutoff)
                    key = booking.id, activity.version
                    forecast = latest(
                        self.forecasts.get((activity.id, activity.version), ()), cutoff
                    )
                    distance = latest(self.distances.get(key, ()), cutoff)
                    start = activity.starts_at.astimezone(MYT)
                    values = FeatureValues(
                        prior_attended=attended,
                        prior_no_shows=no_show,
                        reliability=(attended + 8) / (attended + no_show + 10),
                        lead_hours=(activity.starts_at - booking.known_at).total_seconds() / 3600,
                        prior_cancellations=cancelled,
                        prior_late_cancellations=late,
                        category=activity.category,
                        min_players=activity.min_players,
                        max_players=activity.max_players,
                        fee_minor_units=activity.fee_minor_units,
                        local_weekday=start.weekday(),
                        local_hour=start.hour,
                        booked_seats=len(members),
                        reminder_sent=latest(self.reminders.get(key, ()), cutoff) is not None,
                        forecast_rain_probability=forecast.rain_probability if forecast else None,
                        distance_km=distance.kilometers if distance else None,
                    )
                    result.append(Snapshot(booking.id, activity, horizon, cutoff, values))
        return result

    def samples(self) -> tuple[DateSplit, list[Sample], dict[str, int]]:
        snapshots = self.snapshots()
        start_days: dict[str, date] = {}
        for snapshot in sorted(snapshots, key=lambda row: row.cutoff):
            start_days.setdefault(
                snapshot.activity.id, snapshot.activity.starts_at.astimezone(MYT).date()
            )
        split = split_by_date(start_days.values())
        first_cutoff: dict[Partition, datetime] = {}
        for snapshot in sorted(snapshots, key=lambda row: row.cutoff):
            first_cutoff.setdefault(
                split.partitions[start_days[snapshot.activity.id]], snapshot.cutoff
            )
        boundaries = dict(
            zip(PARTITIONS[:-1], (first_cutoff[p] for p in PARTITIONS[1:]), strict=True)
        )
        samples = []
        excluded = {
            "label_embargo": 0,
            "not_verified": 0,
            "activity_cancelled": 0,
            "no_seat_at_start": 0,
        }
        for snapshot in snapshots:
            partition = split.partitions[start_days[snapshot.activity.id]]
            boundary = boundaries.get(partition)
            labels = self.labels.get(snapshot.booking_id, ())
            versions = self.activities[snapshot.activity.id]
            label = labels[-1] if labels else None
            activity = versions[-1]
            if boundary is not None:
                label = latest(labels, boundary, inclusive=False)
                activity = latest(versions, boundary, inclusive=False) or snapshot.activity
                if label is None or snapshot.cutoff >= boundary or activity.ends_at >= boundary:
                    excluded["label_embargo"] += 1
                    continue
            if activity.status == "cancelled":
                excluded["activity_cancelled"] += 1
                continue
            seat = latest(self.bookings[snapshot.booking_id], activity.starts_at)
            if seat is None or seat.status != "confirmed":
                excluded["no_seat_at_start"] += 1
            elif label is None or not label.verified or label.known_at <= snapshot.cutoff:
                excluded["not_verified"] += 1
            else:
                samples.append(
                    Sample(snapshot, partition, label.label == "no_show", label.known_at)
                )
        return split, samples, excluded
