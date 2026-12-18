"""Test data for the local W3 and W4 browser exits. Run only on a disposable loopback database."""

import argparse
import json
import os
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from pwdlib import PasswordHash
from sqlalchemy import make_url, select
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine
from gatherx.modules.activities.models import Activity, Category
from gatherx.modules.checkin.models import AttendanceEvent, AttendanceLabel
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp.models import Rsvp
from gatherx.modules.users.models import User, UserInterest, UserRole
from gatherx.worker.dispatch import drain_email, drain_outbox

DISPOSABLE_DATABASES = ("gatherx_w3_exit_", "gatherx_w4_exit_")
# A chat notice queues its own chat.message_created, so one drain is not always the last one.
MAX_OUTBOX_PASSES = 10


def drain_outbox_fully() -> int:
    total = 0
    for _ in range(MAX_OUTBOX_PASSES):
        processed = drain_outbox()
        total += processed
        if processed == 0:
            break
    return total


def seed(session: Session, run: str, password: str) -> dict[str, str]:
    category = session.scalars(select(Category.id).where(Category.code == "futsal")).one()
    area = session.scalars(select(Region.id).where(Region.code == "my-sgr-petaling-jaya")).one()
    password_hash = PasswordHash.recommended().hash(password)
    for actor, name in (("host", "W3 Host"), ("a", "W3 Player A"), ("b", "W3 Player B")):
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
        session.add(UserRole(user_id=user_id, role="participant"))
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
    args = parser.parse_args()

    loopback = {"127.0.0.1", "localhost", "::1"}
    settings = get_settings()
    url = make_url(settings.database_url)
    if url.host not in loopback or not (url.database or "").startswith(DISPOSABLE_DATABASES):
        parser.error("Use a disposable loopback database named gatherx_w[34]_exit_*.")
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
    with Session(get_engine()) as session, session.begin():
        if args.command == "seed":
            print(json.dumps(seed(session, args.run, os.environ["GATHERX_W3_TEST_PASSWORD"])))
        else:
            finish(session, args.slug, args.checked_in_email)


if __name__ == "__main__":
    main()
