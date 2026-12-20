from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key
from gatherx.integrations.realtime import publish_activity_event
from gatherx.modules.auth import service as auth_service
from gatherx.modules.badges import service as badges_service
from gatherx.modules.badges.schemas import AttendanceVerified
from gatherx.modules.chat import service as chat_service
from gatherx.modules.checkin import service as attendance_service
from gatherx.modules.gear import service as gear_service
from gatherx.modules.media import service as media_service
from gatherx.modules.notifications import service as notifications_service
from gatherx.modules.rsvp import service as rsvp_service
from gatherx.modules.users.schemas import ProfileMediaKind
from gatherx.outbox.repository import Claim, Queue
from gatherx.outbox.service import dispatch, purge_old_work


def _scheduled_rsvp_job(claim: Claim) -> None:
    rsvp_id = UUID(str(claim.payload["rsvp_id"]))
    activity_id = UUID(str(claim.payload["activity_id"]))
    key_rsvp, kind, *occurrence = claim.key.split(":")
    if UUID(key_rsvp) != rsvp_id or kind != claim.kind:
        raise ValueError("Unexpected scheduled task key")
    if kind == "user_reminder":
        offset, version = occurrence
        offset_minutes = int(offset)
    else:
        (version,) = occurrence
        offset_minutes = None
    if kind != "offer_expiry":
        # Reminder keys carry schedule_version; the RSVP version lives in its own column.
        notifications_service.enqueue_reminder(
            claim.id,
            activity_id,
            rsvp_id,
            int(str(claim.payload["rsvp_version"])),
            kind,
            claim.correlation_id,
            schedule_version=int(version),
            offset_minutes=offset_minutes,
        )
        return
    with Session(get_engine()) as session:
        rsvp_service.expire(session, activity_id, rsvp_id, int(version), claim.correlation_id)


def _scheduled_job(claim: Claim) -> None:
    if claim.kind == "label_finalise":
        activity_id = UUID(str(claim.payload["activity_id"]))
        key_activity, kind, version = claim.key.split(":")
        if UUID(key_activity) != activity_id or kind != claim.kind or not version.startswith("v"):
            raise ValueError("Unexpected attendance task key")
        with Session(get_engine()) as session:
            attendance_service.finalise(
                session,
                activity_id,
                claim.occurred_at,
                claim.correlation_id,
                schedule_version=int(version[1:]),
            )
    else:
        _scheduled_rsvp_job(claim)


def purge_infrastructure() -> int:
    now = datetime.now(UTC)
    with Session(get_engine()) as session:
        return (
            auth_service.purge_expired_tokens(session, now)
            + purge_old_work(session, now)
            + rsvp_service.purge_expired_receipts(session, now)
            + gear_service.purge(session, now)
            + _purge_chats(session, now)
            + notifications_service.purge(session, now)
        )


def _purge_chats(session: Session, now: datetime) -> int:
    """Delete chats past their 30-day cutoff, one bounded batch at a time (ADR 0020)."""
    total = 0
    while removed := chat_service.purge_expired(session, now):
        total += removed
    return total


def drain_outbox() -> int:
    return dispatch(Queue.OUTBOX, _activity_event)


def drain_scheduled() -> int:
    return dispatch(Queue.SCHEDULED, _scheduled_job)


def _chat_notice(claim: Claim) -> None:
    params = claim.payload.get("params")
    with Session(get_engine()) as session:
        chat_service.compose_notice(
            session,
            claim.key,
            UUID(str(claim.payload["activity_id"])),
            str(claim.payload["code"]),
            {str(k): str(v) for k, v in params.items()} if isinstance(params, dict) else None,
            claim.occurred_at,
            claim.correlation_id,
        )


def _activity_event(claim: Claim) -> None:
    if claim.kind == media_service.DELETE_EVENT:
        media_service.delete_file(
            ProfileMediaKind(str(claim.payload["kind"])), UUID(str(claim.payload["file_id"]))
        )
        return
    if claim.kind == "chat.system_message":
        # The composer queues its own chat.message_created; this request is not published.
        _chat_notice(claim)
        return
    if claim.kind == "rsvp.updated":
        if claim.payload["status"] in ("cancelled", "withdrawn", "expired"):
            activity_id = UUID(str(claim.payload["activity_id"]))
            user_id = UUID(str(claim.payload["user_id"]))
            with Session(get_engine()) as session:
                gear_service.clear_after_rsvp_change(session, activity_id, user_id)
                chat_service.drop_votes_after_rsvp_change(
                    session, activity_id, user_id, claim.correlation_id
                )
        notifications_service.enqueue_rsvp_update(claim.id, claim.payload, claim.correlation_id)
    publish_activity_event(claim)


def _deliver_push(claim: Claim) -> None:
    notifications_service.send(UUID(str(claim.payload["notification_id"])), claim.attempts)


def _deliver_notification(claim: Claim) -> None:
    notifications_service.send_email(UUID(str(claim.payload["notification_id"])), claim.attempts)


def _deliver_email(claim: Claim) -> None:
    auth_service.deliver_email(UUID(str(claim.payload["token_id"])), get_signing_key())


def _poll_receipt(claim: Claim) -> None:
    notification, kind = claim.key.split(":")
    if kind != "receipt_check":
        raise ValueError("Unexpected receipt task key")
    notifications_service.check_receipt(UUID(notification), claim.attempts)


def drain_push() -> int:
    return dispatch(Queue.OUTBOX, _deliver_push, kind="notification.send")


def drain_notifications() -> int:
    """Send the email notifications (`notification.deliver`); in-app rows need no sending."""
    return dispatch(Queue.OUTBOX, _deliver_notification, kind="notification.deliver")


def _verify_badges(claim: Claim) -> None:
    with Session(get_engine()) as session, session.begin():
        badges_service.apply_verified(
            session,
            AttendanceVerified.model_validate(claim.payload),
            notify=True,
            request_id=claim.correlation_id,
        )


def _notify_badge(claim: Claim) -> None:
    notifications_service.enqueue_badge_awarded(claim.payload, claim.correlation_id)


def drain_badges() -> int:
    """Award badges from `attendance.verified`. Its payload names people: never published."""
    return dispatch(Queue.OUTBOX, _verify_badges, kind="attendance.verified")


def drain_badge_notices() -> int:
    """Turn each `badge.awarded` into one in-app notice."""
    return dispatch(Queue.OUTBOX, _notify_badge, kind="badge.awarded")


def drain_email() -> int:
    return dispatch(Queue.OUTBOX, _deliver_email, kind="email.send")


def drain_receipts() -> int:
    return dispatch(Queue.SCHEDULED, _poll_receipt, kind="receipt_check")
