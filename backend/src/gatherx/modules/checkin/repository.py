from datetime import datetime
from typing import Literal
from uuid import UUID, uuid4

from sqlalchemy import Select, and_, func, select, text
from sqlalchemy.orm import Session

from gatherx.modules.checkin.models import AttendanceEvent, AttendanceLabel

TaskKind = Literal["verify_reminder", "verify_last_call", "label_finalise"]


def has_evidence(session: Session, booking_ids: Select[tuple[UUID]]) -> bool:
    events = select(AttendanceEvent.id).where(AttendanceEvent.rsvp_id.in_(booking_ids))
    labels = select(AttendanceLabel.id).where(
        AttendanceLabel.rsvp_id.in_(booking_ids),
        AttendanceLabel.source.in_(("checkin", "organiser")),
    )
    return bool(session.scalar(select(events.exists() | labels.exists())))


def latest_labels(session: Session, ids: set[UUID]) -> dict[UUID, AttendanceLabel]:
    if not ids:
        return {}
    rows = session.scalars(
        select(AttendanceLabel)
        .where(AttendanceLabel.rsvp_id.in_(ids))
        .distinct(AttendanceLabel.rsvp_id)
        .order_by(AttendanceLabel.rsvp_id, AttendanceLabel.label_version.desc())
    )
    return {row.rsvp_id: row for row in rows}


def label_history(session: Session, ids: set[UUID]) -> list[tuple[AttendanceLabel, str | None]]:
    """Every label of these bookings, oldest first, with the reason if it was a correction."""
    if not ids:
        return []
    # A label and its event are written together, with the same time.
    event = and_(
        AttendanceEvent.rsvp_id == AttendanceLabel.rsvp_id,
        AttendanceEvent.recorded_at == AttendanceLabel.created_at,
        AttendanceEvent.event_type == "correction",
    )
    query = (
        select(AttendanceLabel, AttendanceEvent.correction_reason)
        .outerjoin(AttendanceEvent, event)
        .where(AttendanceLabel.rsvp_id.in_(ids))
        .order_by(AttendanceLabel.rsvp_id, AttendanceLabel.label_version)
    )
    return [(label, reason) for label, reason in session.execute(query)]


def confirmed_outcomes(
    session: Session, bookings: Select[tuple[UUID, UUID]]
) -> list[tuple[UUID, int, int]]:
    booking = bookings.subquery()
    booking_id, person = booking.c
    latest = (
        select(person.label("user_id"), AttendanceLabel.label, AttendanceLabel.source)
        .join(booking, booking_id == AttendanceLabel.rsvp_id)
        .distinct(AttendanceLabel.rsvp_id)
        .order_by(AttendanceLabel.rsvp_id, AttendanceLabel.label_version.desc())
        .subquery()
    )
    rows = session.execute(
        select(
            latest.c.user_id,
            func.count().filter(latest.c.label == "attended"),
            func.count().filter(latest.c.label == "no_show"),
        )
        .where(
            latest.c.label.in_(("attended", "no_show")),
            latest.c.source.in_(("checkin", "organiser")),
        )
        .group_by(latest.c.user_id)
    )
    return [(user_id, attended, no_shows) for user_id, attended, no_shows in rows]


def verified_attended_bookings() -> Select[tuple[UUID]]:
    """The bookings whose current label is `attended`, set by the host or a check-in (INV-26)."""
    latest = (
        select(AttendanceLabel.rsvp_id, AttendanceLabel.label, AttendanceLabel.source)
        .distinct(AttendanceLabel.rsvp_id)
        .order_by(AttendanceLabel.rsvp_id, AttendanceLabel.label_version.desc())
        .subquery()
    )
    return select(latest.c.rsvp_id).where(
        latest.c.label == "attended", latest.c.source.in_(("checkin", "organiser"))
    )


def cancel_tasks(session: Session, activity_id: UUID) -> None:
    session.execute(
        text("""
        UPDATE scheduled_tasks SET status = 'cancelled', locked_until = NULL
        WHERE activity_id = :activity
            AND kind IN ('verify_reminder', 'verify_last_call', 'label_finalise')
            AND status IN ('pending', 'processing', 'retry_pending')
        """),
        {"activity": activity_id},
    )


def schedule_task(
    session: Session, activity_id: UUID, kind: TaskKind, schedule_version: int, due_at: datetime
) -> None:
    session.execute(
        text("""
        INSERT INTO scheduled_tasks (id, kind, activity_id, due_at, idempotency_key)
        VALUES (:id, :kind, :activity, :due, :key)
        ON CONFLICT (idempotency_key) DO NOTHING
        """),
        {
            "id": uuid4(),
            "kind": kind,
            "activity": activity_id,
            "due": due_at,
            "key": f"{activity_id}:{kind}:v{schedule_version}",
        },
    )
