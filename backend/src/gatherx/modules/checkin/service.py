from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import cast
from uuid import UUID, uuid4

from sqlalchemy import Select
from sqlalchemy.orm import Session

from gatherx.modules.activities import service as activities
from gatherx.modules.activities.exceptions import StaleActivityVersion
from gatherx.modules.activities.schemas import ActivityStatus
from gatherx.modules.checkin import repository
from gatherx.modules.checkin.exceptions import (
    AttendanceAlreadyRecorded,
    AttendanceNotFound,
    InvalidAttendanceEvidence,
    StaleAttendance,
    VerificationClosed,
)
from gatherx.modules.checkin.models import AttendanceEvent, AttendanceLabel
from gatherx.modules.checkin.schemas import (
    AttendanceEntry,
    AttendancePage,
    AttendanceResult,
    AttendanceSource,
    AttendanceStatus,
    CurrentLabel,
    MarkRemainingPresent,
    VerifyAttendance,
)
from gatherx.modules.rsvp import service as rsvps
from gatherx.modules.users.service import DELETED_USER, get_display_names

_VERIFICATION_WINDOW = timedelta(hours=24)
# The second reminder to the host comes this long before the deadline (ADR 0011).
_LAST_CALL = timedelta(hours=4)


def closes_at(ends_at: datetime) -> datetime:
    """When the attendance of an activity with this end closes (§7.3)."""
    return ends_at + _VERIFICATION_WINDOW


def _deadline(activity: activities.RsvpActivity) -> datetime:
    return closes_at(activity.ends_at)


def verified_attended_bookings() -> Select[tuple[UUID]]:
    """A subquery of booking ids with a verified `attended` label (T-W6.01)."""
    return repository.verified_attended_bookings()


def current_labels(session: Session, booking_ids: set[UUID]) -> dict[UUID, CurrentLabel]:
    """The latest label of each booking that has one; a timeout `unknown` is not verified."""
    return {
        rsvp_id: CurrentLabel(
            label=cast(AttendanceStatus, row.label),
            verified=row.source in ("checkin", "organiser"),
            host_confirmed=row.source == "organiser",
            verified_at=row.verified_at,
        )
        for rsvp_id, row in repository.latest_labels(session, booking_ids).items()
    }


def confirmed_outcomes(
    session: Session, bookings: Select[tuple[UUID, UUID]]
) -> dict[UUID, tuple[int, int]]:
    """(attended, no-shows) for each person with a confirmed outcome among these bookings.

    `bookings` selects (booking, person). Only the current label counts, and only when a check-in
    or the host set it: `unknown` is not a no-show (INV-11).
    """
    return {
        user_id: (attended, no_shows)
        for user_id, attended, no_shows in repository.confirmed_outcomes(session, bookings)
    }


def can_cancel_after_start(
    session: Session, activity: activities.RsvpActivity, now: datetime
) -> bool:
    return _verification_open_at_deadline(activity, now) and not repository.has_evidence(
        session, rsvps.booking_ids(activity.id)
    )


def _verification_open_at_deadline(activity: activities.RsvpActivity, now: datetime) -> bool:
    return activity.status == ActivityStatus.PUBLISHED and now < _deadline(activity)


def _verification_open(activity: activities.RsvpActivity, now: datetime) -> bool:
    return activity.ends_at <= now and _verification_open_at_deadline(activity, now)


def _record_labels(
    session: Session,
    labels: dict[UUID, AttendanceStatus],
    previous: dict[UUID, AttendanceLabel],
    source: AttendanceSource,
    now: datetime,
    *,
    actor: UUID | None = None,
    reason: str | None = None,
) -> None:
    for rsvp_id, label in labels.items():
        old = previous.get(rsvp_id)
        if source == "organiser":
            if old is not None:
                event = "correction"
            else:
                event = "verified_present" if label == "attended" else "verified_absent"
            session.add(
                AttendanceEvent(
                    id=uuid4(),
                    rsvp_id=rsvp_id,
                    event_type=event,
                    actor_id=actor,
                    correction_reason=reason,
                    recorded_at=now,
                )
            )
        session.add(
            AttendanceLabel(
                id=uuid4(),
                rsvp_id=rsvp_id,
                label=label,
                source=source,
                label_version=old.label_version + 1 if old is not None else 1,
                verified_by=actor,
                verified_at=now if actor is not None else None,
                supersedes_id=old.id if old is not None else None,
                created_at=now,
            )
        )
    rsvps.update_attendance_cache(session, {rsvp_id: label for rsvp_id, label in labels.items()})


def read_attendance(
    session: Session, activity_id: UUID, user_id: UUID, cursor: UUID | None, limit: int
) -> AttendancePage:
    with session.begin():
        activities.require_roster_access(
            session,
            activity_id,
            user_id,
            rsvps.limited_activities(user_id),
            rsvps.historical_activities(user_id),
        )
        activity = activities.read_for_rsvp(session, activity_id)
        now = datetime.now(UTC)
        rows = rsvps.attendance_bookings(
            session,
            activity_id,
            cursor=cursor,
            limit=limit,
            cutoff=None
            if activity.status == ActivityStatus.CANCELLED
            else min(now, activity.ends_at),
        )
        labels = repository.latest_labels(session, {row.id for row in rows[:limit]})
        names = get_display_names(session, {row.user_id for row in rows[:limit]})
        items = []
        for row in rows[:limit]:
            label = labels.get(row.id)
            items.append(
                AttendanceEntry.model_validate(
                    {
                        "rsvp_id": row.id,
                        "display_name": names[row.user_id] or DELETED_USER,
                        "is_deleted": names[row.user_id] is None,
                        "label": label.label if label else "pending",
                        "label_version": label.label_version if label else 0,
                        "source": label.source if label else None,
                        "verified_at": label.verified_at if label else None,
                    }
                )
            )
        return AttendancePage(
            activity_version=activity.version,
            activity_status=activity.status,
            verification_opens_at=activity.ends_at,
            verification_deadline=_deadline(activity),
            verification_open=_verification_open(activity, now),
            items=items,
            next_cursor=rows[limit - 1].id if len(rows) > limit else None,
        )


@dataclass(frozen=True)
class AttendanceRecord:
    """One recorded result. A correction adds a record; nothing is overwritten."""

    label: str
    version: int
    source: str
    verified_by: UUID | None
    at: datetime
    correction_reason: str | None


def attendance_history(
    session: Session, activity_id: UUID
) -> list[tuple[UUID, list[AttendanceRecord]]]:
    """Every record of each person the host confirms, oldest first, for the owner's server command
    (T-W8.05). The people are those of the host's list; one without a record is still pending."""
    activity = activities.read_for_rsvp(session, activity_id)
    cancelled = activity.status == ActivityStatus.CANCELLED
    bookings = rsvps.attendance_bookings(
        session, activity_id, cutoff=None if cancelled else min(datetime.now(UTC), activity.ends_at)
    )
    records: dict[UUID, list[AttendanceRecord]] = {row.id: [] for row in bookings}
    for label, reason in repository.label_history(session, set(records)):
        records[label.rsvp_id].append(
            AttendanceRecord(
                label.label,
                label.label_version,
                label.source,
                label.verified_by,
                label.created_at,
                reason,
            )
        )
    return [(row.user_id, records[row.id]) for row in bookings]


def verify_attendance(
    session: Session,
    activity_id: UUID,
    user_id: UUID,
    data: VerifyAttendance | MarkRemainingPresent,
) -> AttendanceResult:
    with session.begin():
        activities.require_roster_access(
            session,
            activity_id,
            user_id,
            rsvps.limited_activities(user_id),
            rsvps.historical_activities(user_id),
        )
        activity = activities.lock_for_rsvp(session, activity_id)
        now = datetime.now(UTC)
        if activity.version != data.activity_version:
            raise StaleActivityVersion
        if not _verification_open(activity, now):
            raise VerificationClosed
        bookings = rsvps.attendance_bookings(session, activity_id, cutoff=activity.ends_at)
        ids = {row.id for row in bookings}
        if isinstance(data, MarkRemainingPresent):
            previous = repository.latest_labels(session, ids)
            labels: dict[UUID, AttendanceStatus] = dict.fromkeys(ids - previous.keys(), "attended")
            _record_labels(session, labels, previous, "organiser", now, actor=user_id)
            return AttendanceResult(updated=len(labels))
        if data.rsvp_id not in ids:
            raise AttendanceNotFound
        previous = repository.latest_labels(session, {data.rsvp_id})
        old = previous.get(data.rsvp_id)
        if data.label_version != (old.label_version if old else 0):
            raise StaleAttendance
        if old is not None and old.label == data.label:
            return AttendanceResult(updated=0)
        if (old is None) != (data.correction_reason is None) or (old and old.source == "checkin"):
            raise InvalidAttendanceEvidence
        _record_labels(
            session,
            {data.rsvp_id: data.label},
            previous,
            "organiser",
            now,
            actor=user_id,
            reason=data.correction_reason,
        )
        return AttendanceResult(updated=1)


def schedule_activity(
    session: Session,
    previous: activities.RsvpActivity,
    current: activities.RsvpActivity,
    now: datetime,
) -> None:
    if current.status == ActivityStatus.CANCELLED:
        repository.cancel_tasks(session, current.id)
        ids = {row.id for row in rsvps.attendance_bookings(session, current.id)}
        labels: dict[UUID, AttendanceStatus] = dict.fromkeys(ids, "not_applicable")
        _record_labels(session, labels, repository.latest_labels(session, ids), "system", now)
        return
    if current.status != ActivityStatus.PUBLISHED:
        return
    if previous.status == ActivityStatus.PUBLISHED:
        if previous.schedule_version == current.schedule_version:
            return
        if previous.time_range != current.time_range:
            ids = {row.id for row in rsvps.attendance_bookings(session, current.id)}
            if repository.latest_labels(session, ids):
                raise AttendanceAlreadyRecorded
        repository.cancel_tasks(session, current.id)
    deadline = _deadline(current)
    reminders: dict[repository.TaskKind, datetime] = {
        "verify_reminder": current.ends_at,
        "verify_last_call": deadline - _LAST_CALL,
    }
    for kind, due_at in reminders.items():
        # A new venue after the end moves the tasks too; a reminder already sent is not repeated.
        if due_at > now:
            repository.schedule_task(session, current.id, kind, current.schedule_version, due_at)
    repository.schedule_task(
        session, current.id, "label_finalise", current.schedule_version, deadline
    )


def host_to_remind(session: Session, activity_id: UUID, *, schedule_version: int) -> UUID | None:
    """The host who still has attendance to confirm (ADR 0011), or None.

    None: everyone has a label, nobody but the host had a seat, or the reminder is stale because
    the schedule changed, the activity was cancelled or the 24 hours are over.
    """
    with session.begin():
        activity = activities.read_for_rsvp(session, activity_id)
        if activity.schedule_version != schedule_version or not _verification_open(
            activity, datetime.now(UTC)
        ):
            return None
        bookings = rsvps.attendance_bookings(session, activity_id, cutoff=activity.ends_at)
        ids = {row.id for row in bookings}
        if ids == repository.latest_labels(session, ids).keys():
            return None
        return activities.organiser_ids(session, {activity_id})[activity_id]


def finalise(
    session: Session,
    activity_id: UUID,
    scheduled_for: datetime,
    request_id: str,
    *,
    schedule_version: int,
) -> None:
    with session.begin():
        activity = activities.lock_for_rsvp(session, activity_id)
        now = datetime.now(UTC)
        if (
            activity.status != ActivityStatus.PUBLISHED
            or activity.schedule_version != schedule_version
            or scheduled_for != _deadline(activity)
            or now < scheduled_for
        ):
            return
        ids = {
            row.id
            for row in rsvps.attendance_bookings(session, activity_id, cutoff=activity.ends_at)
        }
        previous = repository.latest_labels(session, ids)
        labels: dict[UUID, AttendanceStatus] = dict.fromkeys(ids - previous.keys(), "unknown")
        _record_labels(session, labels, previous, "timeout", now)
        activities.complete_attendance(session, activity_id, now, request_id)
