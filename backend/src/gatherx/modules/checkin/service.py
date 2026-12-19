from datetime import UTC, datetime, timedelta
from typing import cast
from uuid import UUID, uuid4

from sqlalchemy import Select
from sqlalchemy.orm import Session

from gatherx.modules.activities import service as activities
from gatherx.modules.activities.exceptions import StaleActivityVersion
from gatherx.modules.activities.schemas import ActivityStatus
from gatherx.modules.badges.schemas import AttendanceVerified, AttendedRsvp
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
from gatherx.modules.users.service import get_display_names
from gatherx.outbox.repository import enqueue

_VERIFICATION_WINDOW = timedelta(hours=24)


def _deadline(activity: activities.RsvpActivity) -> datetime:
    return activity.ends_at + _VERIFICATION_WINDOW


def verified_attended_bookings() -> Select[tuple[UUID]]:
    """A subquery of booking ids with a verified `attended` label (T-W6.01)."""
    return repository.verified_attended_bookings()


def current_labels(session: Session, booking_ids: set[UUID]) -> dict[UUID, CurrentLabel]:
    """The latest label of each booking that has one; a timeout `unknown` is not verified."""
    return {
        rsvp_id: CurrentLabel(
            label=cast(AttendanceStatus, row.label),
            verified=row.source in ("checkin", "organiser"),
            verified_at=row.verified_at,
        )
        for rsvp_id, row in repository.latest_labels(session, booking_ids).items()
    }


def _verified_event(
    session: Session, activity: activities.RsvpActivity, bookings: list[rsvps.AttendanceBooking]
) -> AttendanceVerified | None:
    """What a finished verification tells the badges, or None if it is not finished (INV-26).

    Finished means the activity has at least one booking and every booking has a label from the
    host or a check-in: nobody is pending and nobody was left to the 24 h timeout. The attended
    list may be empty. Live verification and the backfill both ask this one function.
    """
    labels = repository.latest_labels(session, {booking.id for booking in bookings})
    if not bookings or any(
        (label := labels.get(booking.id)) is None or label.source not in ("checkin", "organiser")
        for booking in bookings
    ):
        return None
    return AttendanceVerified(
        activity_id=activity.id,
        category_id=activity.category_id,
        verified_at=max(label.verified_at or label.created_at for label in labels.values()),
        revision=sum(label.label_version for label in labels.values()),
        attended=[
            AttendedRsvp(rsvp_id=booking.id, user_id=booking.user_id)
            for booking in bookings
            if labels[booking.id].label == "attended"
        ],
    )


def _announce_verified(
    session: Session,
    activity: activities.RsvpActivity,
    bookings: list[rsvps.AttendanceBooking],
    request_id: str,
) -> None:
    """In the verification's own transaction: queue `attendance.verified` if it is finished."""
    event = _verified_event(session, activity, bookings)
    if event is None:
        return
    enqueue(
        session,
        event_type="attendance.verified",
        aggregate_type="activity",
        aggregate_id=activity.id,
        payload=event.model_dump(mode="json"),
        request_id=request_id,
        key=f"{activity.id}:attendance.verified:{event.revision}",
    )


def verified_events(session: Session) -> list[AttendanceVerified]:
    """Every finished verification on record, oldest first (the badge backfill, T-W6.06)."""
    found = []
    for activity_id in rsvps.activity_ids_of_bookings(session, repository.host_labelled_bookings()):
        activity = activities.read_for_rsvp(session, activity_id)
        if activity.status not in (ActivityStatus.PUBLISHED, ActivityStatus.COMPLETED):
            continue
        bookings = rsvps.attendance_bookings(session, activity_id, cutoff=activity.ends_at)
        if (event := _verified_event(session, activity, bookings)) is not None:
            found.append(event)
    return sorted(found, key=lambda event: (event.verified_at, str(event.activity_id)))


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
                        "display_name": names[row.user_id],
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


def verify_attendance(
    session: Session,
    activity_id: UUID,
    user_id: UUID,
    data: VerifyAttendance | MarkRemainingPresent,
    request_id: str,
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
            if labels:
                _announce_verified(session, activity, bookings, request_id)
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
        _announce_verified(session, activity, bookings, request_id)
        return AttendanceResult(updated=1)


def schedule_activity(
    session: Session,
    previous: activities.RsvpActivity,
    current: activities.RsvpActivity,
    now: datetime,
) -> None:
    if current.status == ActivityStatus.CANCELLED:
        repository.cancel_finalisation(session, current.id)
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
        repository.cancel_finalisation(session, current.id)
    repository.schedule_finalisation(
        session, current.id, current.schedule_version, _deadline(current)
    )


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
