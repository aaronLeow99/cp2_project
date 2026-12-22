import os
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta, timezone
from uuid import uuid4

import pytest
from psycopg.errors import CheckViolation, ForeignKeyViolation
from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.modules.activities.models import Activity, Category, Venue
from gatherx.modules.regions.models import Region
from gatherx.modules.users.models import User

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated PostgreSQL database",
    ),
]
START = datetime(2030, 1, 1, 12, tzinfo=timezone(timedelta(hours=8)))
END = START + timedelta(hours=1)


@pytest.fixture
def scheduled_activity() -> Iterator[tuple[Session, Activity]]:
    with Session(get_engine()) as session:
        category = session.scalars(select(Category).where(Category.code == "sports")).one()
        organiser = User(
            id=uuid4(),
            email=f"{uuid4().hex}@example.com",
            password_hash="fixture",
            display_name="Test organiser",
        )
        area = session.scalars(select(Region.id).where(Region.code == "my-kl-city-centre")).one()
        venue = Venue(
            id=uuid4(),
            name="Test venue",
            address="Test address",
            area_id=area,
            location="SRID=4326;POINT(0 0)",
        )
        session.add_all([organiser, venue])
        session.flush()
        activity = Activity(
            id=uuid4(),
            organiser_id=organiser.id,
            category_id=category.id,
            venue_id=venue.id,
            title="Practice session",
            description="Fixture activity",
            time_range=Range(START, END),
            min_players=2,
            max_players=8,
            waitlist_capacity=0,
            fee_minor_units=150,
            skill_min=1,
            skill_max=5,
        )
        session.add(activity)
        session.flush()
        session.refresh(activity)
        yield session, activity


def test_activity_defaults_and_postgis_index(
    scheduled_activity: tuple[Session, Activity],
) -> None:
    session, activity = scheduled_activity
    assert (activity.status, activity.version, activity.currency, activity.fee_minor_units) == (
        "draft",
        1,
        "MYR",
        150,
    )
    assert activity.cancelled_at is None
    assert activity.created_at.tzinfo is not None
    assert activity.updated_at.tzinfo is not None

    venue = session.get_one(Venue, activity.venue_id)
    assert venue.location
    for longitude, expected in ((0.0001, venue.id), (0.01, None)):
        point = func.ST_GeogFromText(f"SRID=4326;POINT({longitude} 0)")
        query = select(Venue.id).where(
            Venue.id == venue.id, func.ST_DWithin(Venue.location, point, 25)
        )
        assert session.scalar(query) == expected

    indexes = dict(
        session.execute(
            text(
                "SELECT indexname, indexdef FROM pg_indexes "
                "WHERE schemaname = current_schema() AND tablename IN ('venues', 'activities')"
            )
        )
        .tuples()
        .all()
    )
    assert "USING gist (location)" in indexes["ix_venues_location"]
    assert "USING gist (time_range)" in indexes["ix_activities_time_range"]
    assert "(status, organiser_id)" in indexes["ix_activities_status_organiser_id"]


def test_inv15_adjacent_activities_do_not_overlap(
    scheduled_activity: tuple[Session, Activity],
) -> None:
    session, activity = scheduled_activity
    assert activity.time_range.lower is not None and activity.time_range.upper is not None
    assert activity.time_range.lower.astimezone(UTC) == START.astimezone(UTC)
    assert activity.time_range.upper.astimezone(UTC) == END.astimezone(UTC)
    assert activity.time_range.bounds == "[)"
    query = select(Activity.id).where(Activity.id == activity.id)
    assert (
        session.scalar(
            query.where(Activity.time_range.overlaps(Range(END, END + timedelta(hours=1))))
        )
        is None
    )


@pytest.mark.parametrize(
    ("field", "invalid", "constraint"),
    [
        ("min_players", 0, "ck_activities_min_players"),
        ("max_players", 1, "ck_activities_max_players"),
        ("waitlist_capacity", -1, "ck_activities_waitlist_capacity"),
        ("fee_minor_units", -1, "ck_activities_fee"),
        ("skill_min", 6, "ck_activities_skill_range"),
        ("status", "full", "ck_activities_status"),
        ("version", 0, "ck_activities_version"),
        ("time_range", Range(empty=True), "ck_activities_time_range"),
        ("time_range", Range(START, END, bounds="[]"), "ck_activities_time_range"),
        ("time_range", Range(START, None), "ck_activities_time_range"),
        (
            "time_range",
            text("tstzrange(lower(time_range), 'infinity'::timestamptz, '[)')"),
            "ck_activities_time_range",
        ),
    ],
)
def test_activity_constraints_reject_invalid_writes(
    scheduled_activity: tuple[Session, Activity], field: str, invalid: object, constraint: str
) -> None:
    session, activity = scheduled_activity
    with pytest.raises(IntegrityError) as error, session.begin_nested():
        setattr(activity, field, invalid)
        session.flush()
    assert isinstance(error.value.orig, CheckViolation)
    assert error.value.orig.diag.constraint_name == constraint


@pytest.mark.parametrize(
    ("field", "constraint"),
    [
        ("organiser_id", "fk_activities_organiser"),
        ("category_id", "fk_activities_category"),
        ("venue_id", "fk_activities_venue"),
    ],
)
def test_activity_references_must_exist(
    scheduled_activity: tuple[Session, Activity], field: str, constraint: str
) -> None:
    session, activity = scheduled_activity
    with pytest.raises(IntegrityError) as error, session.begin_nested():
        setattr(activity, field, uuid4())
        session.flush()
    assert isinstance(error.value.orig, ForeignKeyViolation)
    assert error.value.orig.diag.constraint_name == constraint
