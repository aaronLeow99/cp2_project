import os
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from psycopg.errors import CheckViolation, ExclusionViolation, ForeignKeyViolation, UniqueViolation
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.modules.activities.models import Activity, Category, Venue
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp.models import Rsvp, RsvpStatusHistory
from gatherx.modules.users.models import User

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated PostgreSQL database",
    ),
]
START = datetime(2030, 1, 1, 4, tzinfo=UTC)
END = START + timedelta(hours=1)
type Schedule = tuple[Session, list[Activity], list[User]]


@pytest.fixture
def schedule() -> Iterator[Schedule]:
    with Session(get_engine()) as session:
        category = session.scalars(select(Category).where(Category.code == "sports")).one()
        users = [
            User(
                id=uuid4(),
                email=f"{uuid4().hex}@example.com",
                password_hash="fixture",
                display_name=role,
            )
            for role in ("Organiser", "First participant", "Second participant")
        ]
        area = session.scalars(select(Region.id).where(Region.code == "my-kl-city-centre")).one()
        venue = Venue(
            id=uuid4(),
            name="Test venue",
            address="Test address",
            area_id=area,
            location="SRID=4326;POINT(0 0)",
        )
        session.add_all([*users, venue])
        session.flush()
        activities = [
            Activity(
                id=uuid4(),
                organiser_id=users[0].id,
                category_id=category.id,
                venue_id=venue.id,
                title="Practice",
                description="",
                time_range=Range(start, end),
                min_players=2,
                max_players=8,
                waitlist_capacity=2,
                fee_minor_units=0,
                skill_min=1,
                skill_max=5,
                status="published",
            )
            for start, end in ((START, END), (START, END), (END, END + timedelta(hours=1)))
        ]
        session.add_all(activities)
        session.flush()
        yield session, activities, users[1:]


def _rsvp(activity: Activity, user_id: UUID, status: str) -> Rsvp:
    return Rsvp(
        id=uuid4(),
        activity_id=activity.id,
        user_id=user_id,
        status=status,
        time_range=activity.time_range,
        offer_expires_at=START - timedelta(minutes=15) if status == "offered" else None,
    )


def test_rsvp_starts_with_pending_attendance_and_records_initial_history(
    schedule: Schedule,
) -> None:
    session, activities, users = schedule
    rsvp = _rsvp(activities[0], users[0].id, "confirmed")
    session.add(rsvp)
    session.flush()
    assert (rsvp.attendance_status, rsvp.version, rsvp.time_range.bounds) == ("pending", 1, "[)")
    assert rsvp.queued_at.tzinfo is not None

    history = RsvpStatusHistory(id=uuid4(), rsvp_id=rsvp.id, to_status="confirmed")
    session.add(history)
    session.flush()
    assert history.from_status is None and history.actor_id is None
    assert history.created_at.tzinfo is not None


def test_inv02_rejects_duplicate_rsvp_even_after_cancellation(schedule: Schedule) -> None:
    session, activities, users = schedule
    session.add(_rsvp(activities[0], users[0].id, "cancelled"))
    with pytest.raises(IntegrityError) as error, session.begin_nested():
        session.add(_rsvp(activities[0], users[0].id, "waitlisted"))
        session.flush()
    assert isinstance(error.value.orig, UniqueViolation)
    assert error.value.orig.diag.constraint_name == "uq_rsvps_activity_user"


@pytest.mark.parametrize("first_status", ["confirmed", "offered"])
@pytest.mark.parametrize("second_status", ["confirmed", "offered"])
def test_inv03_rejects_overlapping_occupied_rsvps(
    schedule: Schedule,
    first_status: str,
    second_status: str,
) -> None:
    session, activities, users = schedule
    session.add(_rsvp(activities[0], users[0].id, first_status))
    with pytest.raises(IntegrityError) as error, session.begin_nested():
        session.add(_rsvp(activities[1], users[0].id, second_status))
        session.flush()
    assert isinstance(error.value.orig, ExclusionViolation)
    assert error.value.orig.diag.constraint_name == "ex_rsvps_user_time_range"


def test_inv03_allows_waitlist_adjacent_and_other_user_but_rejects_conflicting_promotion(
    schedule: Schedule,
) -> None:
    session, activities, users = schedule
    waitlisted = _rsvp(activities[1], users[0].id, "waitlisted")
    session.add_all(
        [
            _rsvp(activities[0], users[0].id, "confirmed"),
            waitlisted,
            _rsvp(activities[2], users[0].id, "confirmed"),
            _rsvp(activities[1], users[1].id, "confirmed"),
        ]
    )
    session.flush()
    with pytest.raises(IntegrityError) as error, session.begin_nested():
        waitlisted.status = "offered"
        waitlisted.offer_expires_at = START - timedelta(minutes=15)
        session.flush()
    assert isinstance(error.value.orig, ExclusionViolation)
    assert waitlisted.status == "waitlisted"


@pytest.mark.parametrize(
    ("field", "invalid", "constraint"),
    [
        ("status", "full", "ck_rsvps_status"),
        ("attendance_status", "unrated", "ck_rsvps_attendance_status"),
        ("time_range", Range(START, END, bounds="[]"), "ck_rsvps_time_range"),
        ("time_range", Range(START, None), "ck_rsvps_time_range"),
        ("version", 0, "ck_rsvps_version"),
        ("status", "offered", "ck_rsvps_offer_expiry"),
    ],
)
def test_rsvp_database_rejects_invalid_data(
    schedule: Schedule,
    field: str,
    invalid: object,
    constraint: str,
) -> None:
    session, activities, users = schedule
    with pytest.raises(IntegrityError) as error, session.begin_nested():
        rsvp = _rsvp(activities[0], users[0].id, "waitlisted")
        setattr(rsvp, field, invalid)
        session.add(rsvp)
        session.flush()
    assert isinstance(error.value.orig, CheckViolation)
    assert error.value.orig.diag.constraint_name == constraint


def test_history_requires_an_existing_rsvp(schedule: Schedule) -> None:
    session, _, _ = schedule
    with pytest.raises(IntegrityError) as error, session.begin_nested():
        session.add(RsvpStatusHistory(id=uuid4(), rsvp_id=uuid4(), to_status="confirmed"))
        session.flush()
    assert isinstance(error.value.orig, ForeignKeyViolation)
    assert error.value.orig.diag.constraint_name == "fk_rsvp_history_rsvp"


@pytest.mark.parametrize(
    ("field", "constraint"), [("activity_id", "fk_rsvps_activity"), ("user_id", "fk_rsvps_user")]
)
def test_rsvp_requires_existing_references(schedule: Schedule, field: str, constraint: str) -> None:
    session, activities, users = schedule
    with pytest.raises(IntegrityError) as error, session.begin_nested():
        rsvp = _rsvp(activities[0], users[0].id, "waitlisted")
        setattr(rsvp, field, uuid4())
        session.add(rsvp)
        session.flush()
    assert isinstance(error.value.orig, ForeignKeyViolation)
    assert error.value.orig.diag.constraint_name == constraint
