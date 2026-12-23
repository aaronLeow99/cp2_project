"""Test data for the local W3 to W6 browser exits (disposable loopback databases only)."""

import argparse
import json
import os
import urllib.parse
import urllib.request
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from email import message_from_bytes, policy
from email.message import EmailMessage
from typing import Any, Self
from unittest import mock
from uuid import uuid4
from zoneinfo import ZoneInfo

from pwdlib import PasswordHash
from sqlalchemy import make_url, select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine
from gatherx.modules.activities.models import Activity, Category
from gatherx.modules.checkin.models import AttendanceEvent, AttendanceLabel
from gatherx.modules.notifications.models import Notification
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp import service as rsvp_service
from gatherx.modules.rsvp.models import Rsvp
from gatherx.modules.users.models import User, UserInterest
from gatherx.outbox import service as outbox_service
from gatherx.outbox.repository import Queue, _due, _implemented
from gatherx.worker import dispatch as worker
from gatherx.worker.dispatch import drain_email, drain_outbox

DISPOSABLE_DATABASES = (
    "gatherx_w3_exit_",
    "gatherx_w4_exit_",
    "gatherx_w5_exit_",
    "gatherx_w6_exit_",
)
# A chat notice queues its own chat.message_created, so one drain is not always the last one.
MAX_OUTBOX_PASSES = 10


def drain_outbox_fully() -> int:
    return drain_fully(drain_outbox, Queue.OUTBOX)


@contextmanager
def clock(instant: datetime | None) -> Iterator[None]:
    """Run as if it were `instant`, for this process only. Nothing stored is changed.

    A reminder is sent only inside its window (`starts - offset <= now < starts`), and a worker
    claims a task only once it is due. This browser run cannot wait a day for a real T-24h, so the
    two clocks that decide it are moved: the scheduler's claim time and the RSVP module's own
    `now`. Persisted due dates stay as the product wrote them.
    """
    if instant is None:
        yield
        return

    moment: datetime = instant

    class Fixed(datetime):
        @classmethod
        def now(cls, tz: Any = None) -> Self:  # noqa: ANN401
            at = moment if tz is None else moment.astimezone(tz)
            return cls(*at.timetuple()[:6], at.microsecond, tzinfo=at.tzinfo)

    real_dispatch = outbox_service.dispatch

    def at_instant(queue: Any, consume: Any, **kwargs: Any) -> int:  # noqa: ANN401
        kwargs["now"] = lambda: moment
        return real_dispatch(queue, consume, **kwargs)

    with (
        mock.patch.object(rsvp_service, "datetime", Fixed),
        mock.patch.object(worker, "dispatch", at_instant),
    ):
        yield


def _rows(queue: Queue, kind: str | None, at: datetime) -> tuple[int, list[str], list[str]]:
    """How many rows `step` would still claim at `at`, the rows that failed or wait to retry, and
    the rows another process still holds.

    The same conditions as `claim_next` and `recover_expired`, read from the database, so a call
    whose consumer failed (and so handled 0 rows) is not mistaken for an idle queue. A
    `processing` row whose lease has expired is due: the next call takes it back. One whose lease
    still runs belongs to another process (a worker on this database, or a call that died).
    """
    column = "event_type" if queue == Queue.OUTBOX else "kind"
    scope = _implemented(queue, kind)
    with get_engine().connect() as conn:
        due = conn.execute(
            text(
                f"SELECT count(*) FROM {queue} WHERE {scope} AND ("
                f"(status IN ('pending', 'retry_pending') AND {_due(queue)} <= :now)"
                " OR (status = 'processing' AND locked_until <= :now))"
            ),
            {"now": at, "kind": kind},
        ).scalar_one()
        broken = conn.execute(
            text(
                f"SELECT {column}, id, status, last_error FROM {queue}"
                f" WHERE status IN ('retry_pending', 'failed') AND {scope} ORDER BY {column}, id"
            ),
            {"kind": kind},
        ).all()
        held = conn.execute(
            text(
                f"SELECT {column}, id, locked_until FROM {queue} WHERE status = 'processing'"
                f" AND locked_until > :now AND {scope} ORDER BY {column}, id"
            ),
            {"now": at, "kind": kind},
        ).all()
    # Event type, row id, status, the error class and the lease only: no payload, so no personal
    # data.
    return (
        int(due),
        [f"{name} {row_id} {status} ({error})" for name, row_id, status, error in broken],
        [
            f"{name} {row_id} processing (lease until {until:%Y-%m-%d %H:%M:%S%z})"
            for name, row_id, until in held
        ],
    )


def drain_fully(
    step: Callable[[], int], queue: Queue, kind: str | None = None, at: datetime | None = None
) -> int:
    """Call `step` until no row it handles is due; fail on a failed or retrying row, and on a row
    still processing when nothing else is due.

    `step` returns the rows it handled successfully, so 0 also follows a call whose consumer
    failed; the database says whether the queue is really idle (as `drain_until_idle` in
    tests/backend/conftest.py). Past the limit, fail rather than stop early.
    """
    total = 0
    for _ in range(MAX_OUTBOX_PASSES):
        total += step()
        due, broken, held = _rows(queue, kind, at or datetime.now(UTC))
        if broken:
            raise SystemExit(f"{queue} rows failed or wait to retry: " + "; ".join(broken))
        if due == 0:
            if held:
                raise SystemExit(f"{queue} rows still processing: " + "; ".join(held))
            return total
    raise SystemExit(
        f"{due} {queue} rows still due after {MAX_OUTBOX_PASSES} dispatch calls ({total} handled):"
        " a consumer keeps adding work, or the journey database holds more than expected."
    )


def outbox_counts(session: Session, kinds: list[str]) -> dict[str, int]:
    """How many outbox events of each kind the journey database holds, published or not."""
    rows = session.execute(
        text(
            "SELECT event_type, count(*) FROM outbox_events WHERE event_type = ANY(:kinds)"
            " GROUP BY event_type"
        ),
        {"kinds": kinds},
    ).tuples()
    return {kind: 0 for kind in kinds} | {kind: int(count) for kind, count in rows}


def inspect(session: Session, slug: str) -> dict[str, Any]:
    """What the product stored for one activity, for the browser test to compare with the UI."""
    activity = session.scalars(select(Activity).where(Activity.public_slug == slug)).one()
    tasks = session.execute(
        text(
            "SELECT kind, idempotency_key AS key, status, due_at, rsvp_id "
            "FROM scheduled_tasks WHERE activity_id = :id ORDER BY due_at, idempotency_key"
        ),
        {"id": activity.id},
    ).mappings()
    rows = session.execute(
        select(Notification, User.email)
        .join(User, User.id == Notification.user_id)
        .where(Notification.activity_id == activity.id)
        .order_by(Notification.created_at, Notification.id)
    )
    seats = session.execute(
        select(Rsvp, User.email)
        .join(User, User.id == Rsvp.user_id)
        .where(Rsvp.activity_id == activity.id)
        .order_by(Rsvp.queued_at, Rsvp.id)
    )
    return {
        "activity": {
            "id": str(activity.id),
            "status": activity.status,
            "schedule_version": activity.schedule_version,
            "starts_at": activity.starts_at.astimezone(UTC).isoformat(),
            "ends_at": activity.ends_at.astimezone(UTC).isoformat(),
        },
        "tasks": [
            {
                "kind": task["kind"],
                "key": task["key"],
                "status": task["status"],
                "due_at": task["due_at"].astimezone(UTC).isoformat(),
                "rsvp_id": str(task["rsvp_id"]) if task["rsvp_id"] else None,
            }
            for task in tasks
        ],
        "notifications": [
            {
                "id": str(row.id),
                "email": email,
                "kind": row.kind,
                "channel": row.channel,
                "status": row.status,
                "last_error": row.last_error,
                "schedule_version": row.schedule_version,
                "offset": row.reminder_offset_minutes,
                "opened": row.opened_at is not None,
            }
            for row, email in rows
        ],
        "rsvps": [
            {
                "id": str(seat.id),
                "email": email,
                "status": seat.status,
                "version": seat.version,
                "organiser": seat.is_organiser,
            }
            for seat, email in seats
        ],
    }


def _unfold(calendar: str) -> str:
    return calendar.replace("\r\n ", "").replace("\n ", "")


def mailbox(recipient: str) -> list[dict[str, Any]]:
    """Every message Mailpit holds for one recipient, parsed (oldest first)."""
    base = os.environ.get("MAILPIT_API_URL", "http://127.0.0.1:8025").rstrip("/")
    query = urllib.parse.urlencode({"query": f"to:{recipient}"})
    with urllib.request.urlopen(f"{base}/api/v1/search?{query}", timeout=15) as response:  # noqa: S310
        found = json.load(response)["messages"]
    found.sort(key=lambda message: message["Created"])
    messages = []
    for item in found:
        with urllib.request.urlopen(  # noqa: S310
            f"{base}/api/v1/message/{item['ID']}/raw", timeout=15
        ) as response:
            parsed = message_from_bytes(response.read(), policy=policy.default)
        assert isinstance(parsed, EmailMessage)
        text_parts, calendars, attachments = [], [], []
        for part in parsed.walk():
            if part.is_multipart():
                continue
            content = part.get_content()
            if part.get_content_type() == "text/calendar":
                calendars.append(str(content))
                attachments.append(part.get_filename())
            elif part.get_content_type() == "text/plain":
                text_parts.append(str(content))
        calendar = calendars[0] if calendars else ""
        headers = "\n".join(f"{name}: {value}" for name, value in parsed.items())
        messages.append(
            {
                "id": item["ID"],
                "message_id": parsed["Message-ID"],
                "to": parsed["To"],
                "subject": parsed["Subject"],
                "text": "\n".join(text_parts),
                "calendar": _unfold(calendar),
                "calendar_longest_line": max(
                    (len(line.encode()) for line in calendar.splitlines()), default=0
                ),
                "calendar_count": len(calendars),
                "attachments": attachments,
                # Everything a person or a mail server can read: headers and every decoded part.
                "everything": "\n".join([headers, *text_parts, *calendars]),
            }
        )
    return messages


def seed(session: Session, run: str, password: str) -> dict[str, str]:
    category = session.scalars(select(Category.id).where(Category.code == "sports")).one()
    area = session.scalars(select(Region.id).where(Region.code == "my-sgr-petaling-jaya")).one()
    password_hash = PasswordHash.recommended().hash(password)
    for actor, name in (
        ("host", "W3 Host"),
        ("a", "W3 Player A"),
        ("b", "W3 Player B"),
    ):
        user_id = uuid4()
        session.add(
            User(
                id=user_id,
                email=f"w3-{run}-{actor}@example.com",
                password_hash=password_hash,
                display_name=name,
                username=f"w3_{run}_{actor}",
                home_area_id=area,
                email_verified_at=datetime.now(UTC),
            )
        )
        session.flush()
        session.add(UserInterest(user_id=user_id, category_id=category, self_skill=3))
    return {"categoryId": str(category), "areaId": str(area)}


def finish(session: Session, slug: str, checked_in_email: str) -> None:
    # Keep the same activity and bookings. Advance only their test timeline into
    # the verification window and add the check-in evidence that the QR path will write.
    now = datetime.now(UTC)
    start = now - timedelta(hours=2)
    end = now - timedelta(hours=1)
    activity = session.scalars(select(Activity).where(Activity.public_slug == slug)).one()
    assert activity.title.startswith("W3 core loop ") and activity.status == "published"
    activity.time_range = Range(start, end)
    seats = session.scalars(
        select(Rsvp).where(Rsvp.activity_id == activity.id, Rsvp.status == "confirmed")
    ).all()
    assert len(seats) == 3 and sum(seat.is_organiser for seat in seats) == 1
    for seat in seats:
        seat.time_range = Range(start, end)
        seat.confirmed_at = start - timedelta(hours=1)
    checked_in = session.scalars(
        select(Rsvp)
        .join(User, User.id == Rsvp.user_id)
        .where(Rsvp.activity_id == activity.id, User.email == checked_in_email)
    ).one()
    assert checked_in in seats and not checked_in.is_organiser
    checked_in.attendance_status = "attended"
    session.add(
        AttendanceEvent(
            id=uuid4(),
            rsvp_id=checked_in.id,
            event_type="checkin_qr",
            actor_id=checked_in.user_id,
            recorded_at=start,
        )
    )
    session.add(
        AttendanceLabel(
            id=uuid4(),
            rsvp_id=checked_in.id,
            label="attended",
            label_version=1,
            source="checkin",
            created_at=start,
        )
    )


def finish_w6(
    session: Session, slug: str, days: int, label: str | None, visibility: str | None
) -> dict[str, str]:
    """Move a test activity into the past and optionally seed a historical label."""
    activity = session.scalars(select(Activity).where(Activity.public_slug == slug)).one()
    assert activity.title.startswith("W6 ") and activity.status == "published"
    end = datetime.now(UTC) - timedelta(days=days, hours=1)
    start = end - timedelta(hours=1)
    activity.time_range = Range(start, end)
    if visibility:
        activity.visibility = visibility
    seats = session.scalars(select(Rsvp).where(Rsvp.activity_id == activity.id)).all()
    for seat in seats:
        seat.time_range = Range(start, end)
        seat.confirmed_at = start - timedelta(hours=1)
    if label:
        (participant,) = [seat for seat in seats if not seat.is_organiser]
        participant.attendance_status = label
        verified = label != "unknown"
        session.add(
            AttendanceLabel(
                id=uuid4(),
                rsvp_id=participant.id,
                label=label,
                label_version=1,
                source="organiser" if verified else "timeout",
                verified_by=activity.organiser_id if verified else None,
                verified_at=end if verified else None,
                created_at=end,
            )
        )
    return {
        "day": start.astimezone(ZoneInfo("Asia/Kuala_Lumpur")).date().isoformat(),
        "verifiedAt": end.isoformat(),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    subcommands = parser.add_subparsers(dest="command", required=True)
    seed_command = subcommands.add_parser("seed")
    seed_command.add_argument("run")
    finish_command = subcommands.add_parser("finish")
    finish_command.add_argument("slug")
    finish_command.add_argument("checked_in_email")
    subcommands.add_parser("drain-email")
    subcommands.add_parser("drain-outbox")
    past = subcommands.add_parser("w6-finish")
    past.add_argument("slug")
    past.add_argument("--days", type=int, default=0)
    past.add_argument("--label", choices=("attended", "no_show", "unknown"))
    past.add_argument("--visibility", choices=("public", "unlisted", "invite_only"))
    for name in ("drain-scheduled", "drain-notifications"):
        timed = subcommands.add_parser(name)
        timed.add_argument("--at", help="act as if it were this UTC time (ISO 8601)")
    inspect_command = subcommands.add_parser("inspect")
    inspect_command.add_argument("slug")
    mail_command = subcommands.add_parser("mail")
    mail_command.add_argument("recipient")
    events_command = subcommands.add_parser("events")
    events_command.add_argument("kinds", nargs="+")
    args = parser.parse_args()

    loopback = {"127.0.0.1", "localhost", "::1"}
    settings = get_settings()
    url = make_url(settings.database_url)
    if url.host not in loopback or not (url.database or "").startswith(DISPOSABLE_DATABASES):
        parser.error("Use a disposable loopback database named gatherx_w[3456]_exit_*.")
    if args.command.startswith("w6-") and not (url.database or "").startswith("gatherx_w6_exit_"):
        parser.error("Use a disposable gatherx_w6_exit_* database for the W6 fixtures.")
    if args.command == "drain-email":
        if settings.smtp_host not in loopback:
            parser.error("Use the local Mailpit SMTP capture server.")
        assert drain_email() >= 1, "No verification email was sent to Mailpit"
        return
    if args.command == "drain-outbox":
        # Chat messages, notices, poll counts and the RSVP consumer all run from the outbox.
        # Email and push stay queued. The number of events handled is the output.
        print(drain_outbox_fully())
        return
    if args.command in ("drain-scheduled", "drain-notifications"):
        instant = datetime.fromisoformat(args.at) if args.at else None
        if instant is not None and instant.tzinfo is None:
            parser.error("--at needs a time zone, for example 2027-01-02T00:00:00+00:00")
        if args.command == "drain-notifications" and settings.smtp_host not in loopback:
            parser.error("Use the local Mailpit SMTP capture server.")
        with clock(instant):
            # The scheduler claims reminder tasks; the email notifications are sent from the
            # outbox through the real SMTP adapter, to Mailpit. Both read `worker.dispatch`.
            if args.command == "drain-scheduled":
                print(drain_fully(worker.drain_scheduled, Queue.SCHEDULED, at=instant))
            else:
                print(
                    drain_fully(
                        worker.drain_notifications, Queue.OUTBOX, "notification.deliver", instant
                    )
                )
        return
    if args.command == "mail":
        if (
            urllib.parse.urlsplit(
                os.environ.get("MAILPIT_API_URL", "http://127.0.0.1:8025")
            ).hostname
            not in loopback
        ):
            parser.error("Use the local Mailpit API.")
        print(json.dumps(mailbox(args.recipient)))
        return
    with Session(get_engine()) as session, session.begin():
        if args.command == "inspect":
            print(json.dumps(inspect(session, args.slug)))
        elif args.command == "events":
            print(json.dumps(outbox_counts(session, args.kinds)))
        elif args.command == "w6-finish":
            print(json.dumps(finish_w6(session, args.slug, args.days, args.label, args.visibility)))
        elif args.command == "seed":
            print(json.dumps(seed(session, args.run, os.environ["GATHERX_W3_TEST_PASSWORD"])))
        else:
            finish(session, args.slug, args.checked_in_email)


if __name__ == "__main__":
    main()
