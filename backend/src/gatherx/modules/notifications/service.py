from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from urllib.parse import urlsplit
from uuid import UUID

from sqlalchemy import Select
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine
from gatherx.core.reminders import STANDARD_REMINDER_OFFSETS
from gatherx.integrations import expo_push, smtp
from gatherx.modules.activities import service as activities
from gatherx.modules.activities.schemas import ActivityStatus
from gatherx.modules.notifications import ics, repository, templates
from gatherx.modules.notifications.exceptions import (
    InvalidNotificationCursor,
    NotificationNotFound,
)
from gatherx.modules.notifications.models import Notification
from gatherx.modules.notifications.rules import REMINDER_KINDS, RULES, Rule, kind_for_update
from gatherx.modules.notifications.schemas import (
    NotificationActivity,
    NotificationItem,
    NotificationOffer,
    NotificationPage,
)
from gatherx.modules.rsvp.service import (
    confirmed_activities,
    host_has_booking,
    limited_activities,
    open_offer,
    reminder_recipient,
)
from gatherx.modules.users import service as users
from gatherx.modules.users.service import (
    delivery_registrations,
    delivery_token,
    hold_active_account,
    revoke_delivery_token,
)
from gatherx.outbox.repository import MAX_ATTEMPTS

# A notification row is kept 90 days after its activity finished (ADR 0022).
RETENTION = timedelta(days=90)
_PURGE_BATCH = 1000
# A change, a cancellation or a removal gets at least this long to reach the phone, also when the
# activity is about to start or has started (owner, 2026-12-28).
_PUSH_AT_LEAST = timedelta(hours=1)
# Taken off a push's lifetime for the request to Expo, so that it never outlives its offer.
_PUSH_MARGIN = timedelta(seconds=10)


def enqueue_rsvp_update(event_id: UUID, payload: dict[str, object], request_id: str) -> bool:
    """Make the rows an `rsvp.updated` event calls for. True if a push now waits to be sent."""
    kind = kind_for_update(payload)
    if kind is None:
        return False
    user_id = UUID(str(payload["user_id"]))
    activity_id = UUID(str(payload["activity_id"]))
    rsvp_id = UUID(str(payload["rsvp_id"]))
    raw_version = payload.get("version")
    version = raw_version if isinstance(raw_version, int) else None
    with Session(get_engine()) as session, session.begin():
        return _enqueue_for_user(
            session,
            user_id,
            activity_id,
            rsvp_id,
            event_id,
            kind,
            request_id,
            # The RSVP version an offer was made at. A newer one alone does not make it stale
            # (`open_offer`). Other kinds are about a change that stays true.
            version=version if RULES[kind].stale_check == "offer" else None,
        )


def enqueue_takedown_notice(event_id: UUID, activity_id: UUID, request_id: str) -> None:
    """Tell the host in the app that the activity was taken down (T-W8.05).

    A host who plays has a booking and is told with the members. A host who cancels their own
    activity gets nothing here, as before."""
    with Session(get_engine()) as session, session.begin():
        activity = activities.notice_activity(session, activity_id)
        if activity is None or not activity.taken_down or host_has_booking(session, activity_id):
            return
        host = activities.organiser_ids(session, {activity_id})[activity_id]
        _enqueue_for_user(
            session, host, activity_id, None, event_id, "activity_cancelled", request_id
        )


def _enqueue_for_user(
    session: Session,
    user_id: UUID,
    activity_id: UUID,
    rsvp_id: UUID | None,
    event_id: UUID,
    kind: str,
    request_id: str,
    *,
    version: int | None = None,
    schedule_version: int | None = None,
    offset_minutes: int | None = None,
) -> bool:
    """One row per channel the kind's rule names (and per device for push), idempotently.

    None for an account that is not active: leaving on behalf of a deleted one is no news to it.
    True if this call made a push row."""
    if not hold_active_account(session, user_id):
        return False
    rule = RULES[kind]
    channels = rule.channels
    base = f"rsvp-notification:{event_id}"
    # A revived reminder task keeps its id; the RSVP version keeps its messages distinct.
    suffix = f":v{version}" if rule.stale_check == "reminder" and version is not None else ""

    def add(
        channel: str, key: str, device_id: UUID | None = None, generation: int | None = None
    ) -> bool:
        id_ = repository.add(
            session,
            user_id=user_id,
            activity_id=activity_id,
            rsvp_id=rsvp_id,
            kind=kind,
            channel=channel,
            key=key,
            request_id=request_id,
            device_id=device_id,
            generation=generation,
            rsvp_version=version,
            schedule_version=schedule_version,
            reminder_offset_minutes=offset_minutes,
        )
        return id_ is not None

    pushed = False
    if "push" in channels and (
        rule.push_to_host
        or activities.organiser_ids(session, {activity_id}).get(activity_id) != user_id
    ):
        for device_id, generation in delivery_registrations(session, user_id):
            key = f"{base}:{device_id}:{generation}{suffix}"
            pushed = add("push", key, device_id, generation) or pushed
    for channel in ("email", "in_app"):
        if channel in channels:
            add(channel, f"{base}:{channel}{suffix}")
    return pushed


def enqueue_reminder(
    job_id: UUID,
    activity_id: UUID,
    rsvp_id: UUID,
    version: int,
    kind: str,
    request_id: str,
    *,
    schedule_version: int,
    offset_minutes: int | None = None,
) -> bool:
    """Make the rows of a reminder that is still right. True if a push now waits to be sent."""
    with Session(get_engine()) as session, session.begin():
        user_id = reminder_recipient(
            session,
            activity_id,
            rsvp_id,
            version,
            kind,
            schedule_version,
            offset_minutes=offset_minutes,
        )
        return user_id is not None and _enqueue_for_user(
            session,
            user_id,
            activity_id,
            rsvp_id,
            job_id,
            kind,
            request_id,
            version=version,
            schedule_version=schedule_version,
            offset_minutes=offset_minutes,
        )


def enqueue_host_reminder(
    job_id: UUID,
    host_id: UUID,
    activity_id: UUID,
    kind: str,
    request_id: str,
    *,
    schedule_version: int,
) -> None:
    """Remind the host to confirm who came (`verify_reminder`, `verify_last_call`)."""
    with Session(get_engine()) as session, session.begin():
        _enqueue_for_user(
            session,
            host_id,
            activity_id,
            None,  # about the activity, not about one booking
            job_id,
            kind,
            request_id,
            schedule_version=schedule_version,
        )


def _current(session: Session, row: Notification) -> bool:
    """Whether the message is still right just before it is sent (not stale).

    Reminders: the activity is published, in the reminder window and on the schedule the reminder
    was made for, and the booking is the same confirmed one. Offers: the offer is still open.
    A row without a check stays true.
    """
    rule = RULES.get(row.kind)
    if rule is None or rule.stale_check is None or row.rsvp_id is None or row.rsvp_version is None:
        return True
    if rule.stale_check != "reminder":
        return open_offer(session, row.rsvp_id, row.user_id) is not None
    if row.schedule_version is None:
        return False
    holder = reminder_recipient(
        session,
        row.activity_id,
        row.rsvp_id,
        row.rsvp_version,
        row.kind,
        row.schedule_version,
        offset_minutes=row.reminder_offset_minutes,
    )
    return holder == row.user_id


def _record_error(id_: UUID, phase: str, error: expo_push.PushError, attempt: int) -> None:
    retry = error.retryable and attempt < MAX_ATTEMPTS
    with Session(get_engine()) as session, session.begin():
        row = session.get(Notification, id_, with_for_update=True)
        if row is None or row.status != phase:
            return
        row.last_error = error.code
        if phase == "queued":
            row.attempts += 1
        if not retry:
            row.status = "failed"
            if phase == "submitted":
                row.receipt_status = "error"
                row.receipt_at = datetime.now(UTC)
            if error.code == "DeviceNotRegistered" and row.device_id and row.device_generation:
                revoke_delivery_token(session, row.user_id, row.device_id, row.device_generation)
    if retry:
        raise error


def _push_deadline(session: Session, row: Notification, now: datetime) -> datetime | None:
    """When this push stops being useful, or None if it already has nothing to say.

    Read from the activity and the offer now, not stored with the row, so a push after a time
    change lives until the new start.
    """
    until = RULES[row.kind].push_until
    if until == "offer_ends":
        if row.rsvp_id is None:
            return None
        offer = open_offer(session, row.rsvp_id, row.user_id)
        return offer.expires_at if offer else None
    activity = activities.notice_activity(session, row.activity_id)
    if activity is None:
        return None
    if until == "t2_reminder":
        return activity.starts_at - STANDARD_REMINDER_OFFSETS["t2_standard"]
    if until == "start_or_hour":
        # With the margin on top, so that a full hour is left once it is taken off.
        return max(activity.starts_at, now + _PUSH_AT_LEAST + _PUSH_MARGIN)
    return activity.starts_at


@dataclass(frozen=True)
class _Push:
    token: str
    body: str
    ttl: int


def _prepare_push(session: Session, row: Notification) -> _Push | str:
    """What to hand to Expo, or the reason this push must not be sent.

    The device, the Push setting and the time left are read now, as for an email."""
    contact = users.notice_contact(session, row.user_id)
    if contact is None or row.device_id is None or row.device_generation is None:
        return "no_recipient"
    token = delivery_token(session, row.user_id, row.device_id, row.device_generation)
    if token is None:
        return "no_recipient"
    if RULES[row.kind].push_optional and not contact.push_enabled:
        return "push_opt_out"
    now = datetime.now(UTC)
    deadline = _push_deadline(session, row, now)
    ttl = int((deadline - now - _PUSH_MARGIN).total_seconds()) if deadline is not None else 0
    if ttl <= 0:
        return "expired"
    return _Push(token, templates.push_text(row.kind, contact.locale), ttl)


def send(id_: UUID, attempt: int) -> None:
    """Deliver one push notification (outbox `notification.send`)."""
    with Session(get_engine()) as session, session.begin():
        row = session.get(Notification, id_)
        if row is None or row.status != "queued" or row.channel != "push":
            return
        valid = _current(session, row)
        row = session.get(Notification, id_, with_for_update=True, populate_existing=True)
        if row is None or row.status != "queued":
            return
        push = _prepare_push(session, row) if valid else "stale"
        if isinstance(push, str):
            row.status = "cancelled"
            row.last_error = push
            return
    try:
        ticket = expo_push.send(push.token, body=push.body, ttl=push.ttl)
    except expo_push.PushError as error:
        _record_error(id_, "queued", error, attempt)
        return

    with Session(get_engine()) as session, session.begin():
        row = session.get(Notification, id_, with_for_update=True)
        if row is None or row.status != "queued":
            return
        submitted = datetime.now(UTC)
        row.status = "submitted"
        row.attempts += 1
        row.last_error = None
        row.provider_ticket_id = ticket
        row.submitted_at = submitted
        repository.schedule_receipt(session, row, submitted)


def check_receipt(id_: UUID, attempt: int) -> None:
    with Session(get_engine()) as session, session.begin():
        row = session.get(Notification, id_)
        if row is None or row.status != "submitted" or row.provider_ticket_id is None:
            return
        ticket = row.provider_ticket_id
    try:
        expo_push.receipt(ticket)
    except expo_push.PushError as error:
        _record_error(id_, "submitted", error, attempt)
        return
    with Session(get_engine()) as session, session.begin():
        row = session.get(Notification, id_, with_for_update=True)
        if row is None or row.status != "submitted":
            return
        row.status = "provider_accepted"
        row.receipt_status = "ok"
        row.receipt_at = datetime.now(UTC)
        row.last_error = None


def _activity_link(slug: str) -> str:
    return f"{get_settings().web_origin}/a/{slug}"


def email_message(
    row: Notification,
    rule: Rule,
    contact: users.NoticeContact,
    activity: activities.NoticeActivity,
) -> EmailMessage:
    """The email for one notification row. Its Message-ID comes from the row, so it is stable."""
    settings = get_settings()
    rendered = templates.render(
        row.kind,
        contact.locale,
        title=activity.title,
        starts_at=activity.starts_at,
        ends_at=activity.ends_at,
        link=_activity_link(activity.public_slug),
        optional=rule.email_optional,
    )
    host = urlsplit(settings.web_origin).hostname or "gatherx.localhost"
    message = EmailMessage()
    message["To"] = contact.email
    message["From"] = settings.mail_from
    message["Message-ID"] = f"<{row.id}@{host}>"
    message["Subject"] = rendered.subject
    message.set_content(rendered.body)
    return message


def _calendar_text(activity: activities.NoticeActivity, origin: str) -> str:
    return ics.build(
        activity_id=activity.id,
        title=activity.title,
        starts_at=activity.starts_at,
        ends_at=activity.ends_at,
        schedule_version=activity.schedule_version,
        url=f"{origin}/a/{activity.public_slug}",
        host=urlsplit(origin).hostname or "gatherx.localhost",
        now=datetime.now(UTC),
    )


def download_calendar(session: Session, reference: str, user_id: UUID) -> str:
    with session.begin():
        activity = activities.calendar_activity(
            session,
            reference,
            user_id,
            limited_activities(user_id),
            confirmed_activities(user_id),
        )
    return _calendar_text(activity, get_settings().web_origin)


def _skip_reason(
    session: Session, row: Notification, rule: Rule
) -> tuple[str | None, EmailMessage | None]:
    """Why the email must not be sent (None to send it), with the message when it is sent."""
    # A row queued before its kind stopped being emailed (owner, 2026-12-30).
    if "email" not in rule.channels:
        return "email_retired", None
    if not _current(session, row):
        return "stale", None
    contact = users.notice_contact(session, row.user_id)
    activity = activities.notice_activity(session, row.activity_id)
    if contact is None or activity is None:
        return "no_recipient", None
    if not contact.verified:
        return "email_unverified", None
    if rule.email_optional and not contact.email_enabled:
        return "email_opt_out", None
    return None, email_message(row, rule, contact, activity)


def send_email(id_: UUID, attempt: int) -> None:
    """Deliver one email notification (outbox `notification.deliver`), at least once.

    Settings and staleness are checked now, not when the row was made. The SMTP call runs outside
    a transaction. If the server accepted the message but the status could not be written, the
    outbox retries and one more copy goes out; the Message-ID is the same, so mail clients can
    fold the copies (ADR 0022).
    """
    with Session(get_engine()) as session, session.begin():
        row = session.get(Notification, id_)
        if row is None or row.status != "queued" or row.channel != "email":
            return
        reason, message = _skip_reason(session, row, RULES[row.kind])
        if reason is not None:
            row = session.get(Notification, id_, with_for_update=True, populate_existing=True)
            if row is not None and row.status == "queued":
                row.status = "cancelled"
                row.last_error = reason
            return
    assert message is not None
    try:
        smtp.send(message)
    except smtp.MailError as error:
        _record_mail_error(id_, str(error), attempt)
        return
    with Session(get_engine()) as session, session.begin():
        row = session.get(Notification, id_, with_for_update=True)
        if row is None or row.status != "queued":
            return
        row.status = "provider_accepted"
        row.attempts += 1
        row.last_error = None
        row.submitted_at = datetime.now(UTC)


def _record_mail_error(id_: UUID, code: str, attempt: int) -> None:
    retry = attempt < MAX_ATTEMPTS
    with Session(get_engine()) as session, session.begin():
        row = session.get(Notification, id_, with_for_update=True)
        if row is None or row.status != "queued":
            return
        row.last_error = code[:64]
        row.attempts += 1
        if not retry:
            row.status = "failed"
    if retry:
        raise smtp.MailError(code)


def purge(session: Session, now: datetime) -> int:
    """Past 90 days after the activity ended, delete a row, or keep a snapshot of it.

    A snapshot is the row itself (kind, channel, status, attempts, times: no content) for a user
    with active research consent, kept so delivery rates can still be reported (system_design
    §14.3, O1). It is marked `research_snapshot_at`, is not shown to the user and goes with a
    withdrawal of consent (`forget_snapshots`).
    """
    total = 0
    finished = activities.finished_activities(now - RETENTION)
    while True:
        with session.begin():
            batch = repository.retention_batch(session, finished, _PURGE_BATCH)
            if not batch:
                return total
            consenting = users.lock_research_consents(session, [user for _, user in batch])
            repository.keep_snapshots(
                session, [id_ for id_, user in batch if user in consenting], now
            )
            repository.delete_rows(session, [id_ for id_, user in batch if user not in consenting])
        total += len(batch)


def forget_snapshots(session: Session, user_id: UUID) -> None:
    """Research consent withdrawn: delete the user's notification snapshots (O1, ADR 0014)."""
    repository.delete_snapshots(session, user_id)


def forget_user(session: Session, user_id: UUID) -> None:
    """Delete every notification of a deleted account, sent or not, and its snapshots."""
    repository.delete_user(session, user_id)


def push_devices() -> Select[tuple[UUID]]:
    """The devices that a stored push notification still names."""
    return repository.push_devices()


def inbox(
    session: Session,
    user_id: UUID,
    cursor: UUID | None,
    limit: int,
    *,
    reminders_only: bool = False,
) -> NotificationPage:
    """`GET /notifications`: the user's in-app rows, newest first, never research snapshots.

    The text is the client's, from `kind`; this adds what the activity is and, for an offer that
    is still open to the user at the same RSVP version, its deadline (read now, not stored).
    """
    with session.begin():
        after = None
        if cursor is not None:
            after = repository.inbox_position(session, user_id, cursor)
            if after is None:
                raise InvalidNotificationCursor
        rows = repository.inbox_page(
            session, user_id, after, limit + 1, kinds=REMINDER_KINDS if reminders_only else None
        )
        more = len(rows) > limit
        rows = rows[:limit]
        found = activities.notice_activities(session, [row.activity_id for row in rows])
        items = []
        for row in rows:
            activity = found.get(row.activity_id)
            if activity is None:
                continue
            offer = None
            if row.kind == "rsvp_offer" and row.rsvp_id:
                current = open_offer(session, row.rsvp_id, user_id)
                if current is not None:
                    offer = NotificationOffer(
                        rsvp_id=row.rsvp_id,
                        version=current.version,
                        expires_at=current.expires_at,
                    )
            items.append(
                NotificationItem(
                    id=row.id,
                    kind=row.kind,
                    created_at=row.created_at,
                    read_at=row.opened_at,
                    activity=NotificationActivity(
                        id=activity.id,
                        public_slug=activity.public_slug,
                        title=activity.title,
                        starts_at=activity.starts_at,
                        status=ActivityStatus(activity.status),
                    ),
                    offer=offer,
                )
            )
        return NotificationPage(
            items=items,
            next_cursor=rows[-1].id if more else None,
            unread_count=repository.unread_count(session, user_id),
        )


def open_notification(session: Session, user_id: UUID, notification_id: UUID) -> None:
    """`POST /notifications/{id}/opened`: the read time, set once (idempotent)."""
    with session.begin():
        if not repository.mark_opened(session, user_id, notification_id, datetime.now(UTC)):
            raise NotificationNotFound


def read_all(session: Session, user_id: UUID) -> int:
    """`POST /notifications/read-all`: rows made up to now are read; returns what is unread."""
    with session.begin():
        repository.mark_all_opened(session, user_id, datetime.now(UTC))
        return repository.unread_count(session, user_id)
