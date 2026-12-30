"""The host's shortfall warning through the API (T-W8.02, ADR 0029)."""

import os
import re
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta, tzinfo
from secrets import token_urlsafe
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy import event, insert, select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine, get_session
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.main import app
from gatherx.modules.activities.models import Activity, Category, Venue
from gatherx.modules.checkin.models import AttendanceLabel
from gatherx.modules.prediction import service as prediction_service
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp.models import Rsvp
from gatherx.modules.users.models import User

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated PostgreSQL database",
    ),
]
# Far from the dates of other tests: the average uses everyone's outcomes of the last 12 months.
NOW = datetime(2035, 1, 1, 4, tzinfo=UTC)
START = NOW + timedelta(hours=4)
WARNING = {"warning": "may_fall_short"}
NOTHING = {"warning": None}


class Clock:
    current = NOW

    @classmethod
    def now(cls, tz: tzinfo | None = None) -> datetime:
        return cls.current.astimezone(tz)


@dataclass
class Scene:
    client: TestClient
    session: Session
    secret: str
    venue_id: UUID
    category_id: UUID
    host: UUID
    past_activities: int = 0

    def people(self, count: int, *, status: str = "active") -> list[UUID]:
        ids = [uuid4() for _ in range(count)]
        gone = status == "deleted"
        self.session.execute(
            insert(User),
            [
                {
                    "id": user_id,
                    "email": None if gone else f"{user_id.hex}@example.com",
                    "password_hash": None if gone else "fixture",
                    "display_name": None if gone else "Risk fixture",
                    "account_status": status,
                    "email_verified_at": None if gone else NOW,
                    "deleted_at": NOW if gone else None,
                }
                for user_id in ids
            ],
        )
        return ids

    def activity(
        self,
        participants: Sequence[UUID],
        *,
        minimum: int = 5,
        start: datetime = START,
        status: str = "published",
        host_plays: bool = False,
        host: UUID | None = None,
        reason: str | None = None,
    ) -> tuple[UUID, list[UUID]]:
        """The activity, and its bookings in the order of `participants`, then the host's."""
        activity_id = uuid4()
        host = host or self.host
        period = Range(start, start + timedelta(hours=1))
        self.session.execute(
            insert(Activity).values(
                id=activity_id,
                organiser_id=host,
                category_id=self.category_id,
                venue_id=self.venue_id,
                title="Session",
                description="",
                status=status,
                min_players=minimum,
                max_players=40,
                waitlist_capacity=2,
                fee_minor_units=0,
                time_range=period,
            )
        )
        rows = [
            {
                "id": uuid4(),
                "activity_id": activity_id,
                "user_id": user_id,
                "status": "cancelled" if reason else "confirmed",
                "cancellation_reason": reason,
                "is_organiser": organiser,
                "time_range": period,
            }
            for user_id, organiser in [
                *((user_id, False) for user_id in participants),
                *([(host, True)] if host_plays else []),
            ]
        ]
        self.session.execute(insert(Rsvp), rows)
        return activity_id, [row["id"] for row in rows if isinstance(row["id"], UUID)]

    def label(self, booking_id: UUID, *labels: tuple[str, str]) -> None:
        """One label after the other, each correcting the one before: (label, source)."""
        previous: UUID | None = None
        for version, (label, source) in enumerate(labels, start=1):
            label_id = uuid4()
            self.session.execute(
                insert(AttendanceLabel).values(
                    id=label_id,
                    rsvp_id=booking_id,
                    label=label,
                    label_version=version,
                    source=source,
                    supersedes_id=previous,
                    created_at=NOW,
                )
            )
            previous = label_id

    def outcome(
        self, user_id: UUID, *labels: tuple[str, str], days_ago: int = 30, reason: str | None = None
    ) -> None:
        self.past_activities += 1
        start = NOW - timedelta(days=days_ago, hours=2 * self.past_activities)
        _, [booking_id] = self.activity([user_id], start=start, status="completed", reason=reason)
        self.label(booking_id, *labels)

    def history(self, *, people: int = 10, attended: int = 27, no_shows: int = 3) -> list[UUID]:
        """Confirmed outcomes, shared evenly among these people."""
        ids = self.people(people)
        labels = ["no_show"] * no_shows + ["attended"] * attended
        for index, label in enumerate(labels):
            self.outcome(ids[index % people], (label, "organiser"))
        return ids

    def risk(self, activity_id: UUID, viewer: UUID | None = None) -> Response:
        token = issue_access_token(viewer or self.host, self.secret, datetime.now(UTC))
        response: Response = self.client.get(
            f"/api/v1/activities/{activity_id}/risk", headers={"Authorization": f"Bearer {token}"}
        )
        return response

    def answer(self, activity_id: UUID) -> object:
        response = self.risk(activity_id)
        assert response.status_code == 200, response.text
        return response.json()


@pytest.fixture
def scene(monkeypatch: pytest.MonkeyPatch) -> Iterator[Scene]:
    """One transaction for the data and the requests, rolled back at the end."""
    monkeypatch.setattr(Clock, "current", NOW)
    monkeypatch.setattr(prediction_service, "datetime", Clock)
    secret = token_urlsafe(48)
    with get_engine().connect() as conn:
        transaction = conn.begin()

        def get_test_session() -> Iterator[Session]:
            with Session(bind=conn, join_transaction_mode="create_savepoint") as session:
                yield session

        monkeypatch.setitem(app.dependency_overrides, get_signing_key, lambda: secret)
        monkeypatch.setitem(app.dependency_overrides, get_session, get_test_session)
        try:
            # Statements on the connection itself, so that nothing waits for a flush.
            with (
                Session(bind=conn, join_transaction_mode="rollback_only") as session,
                TestClient(app) as client,
            ):
                venue_id = uuid4()
                area_id = select(Region.id).where(Region.code == "my-kl-city-centre")
                session.execute(
                    insert(Venue).values(
                        id=venue_id,
                        name="Test venue",
                        address="Test address",
                        area_id=area_id.scalar_subquery(),
                        location="SRID=4326;POINT(0 0)",
                    )
                )
                category_id = session.scalars(
                    select(Category.id).where(Category.code == "social-meetups")
                ).one()
                state = Scene(client, session, secret, venue_id, category_id, uuid4())
                [state.host] = state.people(1)
                yield state
        finally:
            transaction.rollback()


def test_the_host_is_warned_when_too_few_people_may_come(scene: Scene) -> None:
    scene.history()
    activity_id, _ = scene.activity(scene.people(5))
    response = scene.risk(activity_id)
    assert response.json() == WARNING
    assert response.headers["Cache-Control"] == "no-store"
    # One person more than the minimum: a chance of 11% with this average.
    relaxed, _ = scene.activity(scene.people(6), start=START + timedelta(hours=2))
    assert scene.answer(relaxed) == NOTHING


def test_inv13_only_the_host_can_ask(scene: Scene) -> None:
    scene.history()
    participants = scene.people(5)
    activity_id, _ = scene.activity(participants)
    [stranger] = scene.people(1)
    refused = [
        scene.risk(activity_id, participants[0]),
        scene.risk(activity_id, stranger),
        scene.risk(uuid4()),
    ]
    assert [response.status_code for response in refused] == [404] * 3
    bodies = [response.json()["error"] for response in refused]
    assert {(body["code"], body["message"]) for body in bodies} == {
        ("ACTIVITY_NOT_FOUND", bodies[0]["message"])
    }
    assert scene.client.get(f"/api/v1/activities/{activity_id}/risk").status_code == 401


@pytest.mark.parametrize(
    ("before_start", "warn"),
    [
        (timedelta(hours=24, seconds=1), False),
        (timedelta(hours=24), True),
        (timedelta(seconds=1), True),
        (timedelta(0), False),
    ],
)
def test_the_warning_shows_in_the_last_24_hours_before_the_start(
    scene: Scene, before_start: timedelta, warn: bool
) -> None:
    scene.history()
    activity_id, _ = scene.activity(scene.people(5))
    Clock.current = START - before_start
    assert scene.answer(activity_id) == (WARNING if warn else NOTHING)


def test_inv13_the_answer_is_the_same_whatever_the_reason_for_no_warning(scene: Scene) -> None:
    scene.history()
    people = scene.people(5)
    cases = {
        "cancelled": scene.activity(people, status="cancelled"),
        "too few participants besides the host": scene.activity(
            scene.people(4), minimum=5, host_plays=True
        ),
        "fewer bookings than the minimum": scene.activity(scene.people(5), minimum=6),
        "enough people": scene.activity(scene.people(12)),
    }
    bodies = {name: scene.risk(activity_id).content for name, (activity_id, _) in cases.items()}
    assert set(bodies.values()) == {b'{"warning":null}'}, bodies


def test_the_hosts_own_seat_counts_as_certain(scene: Scene) -> None:
    scene.history()
    activity_id, _ = scene.activity(scene.people(5), minimum=6, host_plays=True)
    assert scene.answer(activity_id) == WARNING


@pytest.mark.parametrize(
    ("people", "attended", "no_shows", "warn"),
    [
        (10, 27, 3, True),
        (10, 26, 3, False),  # 29 outcomes
        (9, 27, 3, False),  # nine people
        (10, 30, 0, False),  # no no-show yet
        (10, 0, 30, False),  # nobody came yet
    ],
)
def test_the_average_starts_with_enough_outcomes_of_enough_people(
    scene: Scene, people: int, attended: int, no_shows: int, warn: bool
) -> None:
    scene.history(people=people, attended=attended, no_shows=no_shows)
    activity_id, _ = scene.activity(scene.people(5))
    assert scene.answer(activity_id) == (WARNING if warn else NOTHING)


ATTENDED = ("attended", "organiser")


@pytest.mark.parametrize(
    ("labels", "counts"),
    [
        ([ATTENDED], True),
        ([("attended", "checkin")], True),
        ([("no_show", "organiser")], True),
        ([("unknown", "timeout"), ATTENDED], True),
        ([("unknown", "timeout")], False),
        ([ATTENDED, ("excused", "organiser")], False),
        ([ATTENDED, ("not_applicable", "system")], False),
        ([], False),
    ],
)
def test_inv11_only_a_confirmed_current_label_counts(
    scene: Scene, labels: list[tuple[str, str]], counts: bool
) -> None:
    people = scene.history(attended=26)
    activity_id, _ = scene.activity(scene.people(5))
    assert scene.answer(activity_id) == NOTHING  # one outcome short of 30
    scene.outcome(people[0], *labels)
    assert scene.answer(activity_id) == (WARNING if counts else NOTHING)


def test_outcomes_that_say_nothing_about_coming_do_not_count(scene: Scene) -> None:
    people = scene.history(attended=26)
    activity_id, _ = scene.activity(scene.people(5))
    # Older than 12 months.
    scene.outcome(people[0], ATTENDED, days_ago=366)
    # Removed by the host.
    scene.outcome(people[0], ATTENDED, reason="removed_by_host")
    # Deactivated and deleted accounts.
    for status in ("deactivated", "deleted"):
        scene.outcome(scene.people(1, status=status)[0], ATTENDED)
    # The host's own seat (INV-26).
    _, [seat] = scene.activity(
        [], start=NOW - timedelta(days=20), status="completed", host_plays=True
    )
    scene.label(seat, ATTENDED)
    assert scene.answer(activity_id) == NOTHING
    scene.outcome(people[0], ATTENDED, days_ago=360)
    assert scene.answer(activity_id) == WARNING


def test_inv13_one_persons_record_never_decides_the_warning(scene: Scene) -> None:
    scene.history(people=20, attended=190, no_shows=10)
    group = scene.people(5)
    activity_id, _ = scene.activity(group, minimum=4)
    assert scene.answer(activity_id) == NOTHING
    for _ in range(20):
        scene.outcome(group[0], ("no_show", "organiser"))
    assert scene.answer(activity_id) == NOTHING
    # Two such records: the answer no longer points to one person.
    for _ in range(20):
        scene.outcome(group[1], ("no_show", "organiser"))
    assert scene.answer(activity_id) == WARNING


def test_inv13_the_estimate_is_not_stored(scene: Scene) -> None:
    scene.history()
    activity_id, _ = scene.activity(scene.people(5))
    statements: list[str] = []

    def record(*args: object) -> None:
        statements.append(str(args[2]).split()[0].upper())

    event.listen(get_engine(), "before_cursor_execute", record)
    try:
        assert scene.answer(activity_id) == WARNING
    finally:
        event.remove(get_engine(), "before_cursor_execute", record)
    assert set(statements) <= {"SELECT", "SAVEPOINT", "RELEASE", "ROLLBACK"}, statements
    assert "SELECT" in statements
    tables = scene.session.scalars(
        text(
            "SELECT table_name || '.' || column_name FROM information_schema.columns "
            "WHERE table_schema = 'public' AND (table_name || column_name) ~* 'risk|probab|predict'"
        )
    ).all()
    assert tables == []


def test_inv13_no_response_carries_a_persons_probability_or_risk() -> None:
    words = re.compile(
        r"risk|probab|likel|chance|predict|estimat|reliab|show_up|no_show|absen|score|_rate|^rate",
        re.IGNORECASE,
    )
    schemas = app.openapi()["components"]["schemas"]
    found = {
        f"{name}.{field}"
        for name, schema in schemas.items()
        for field in schema.get("properties", {})
        if words.search(field)
    }
    # The owner's own past attendance, on their own profile only (D-09).
    assert found == {"ProfileStats.show_up_rate", "ShowUpRate.no_show", "ShowUpRate.rate"}
    assert list(schemas["ActivityRisk"]["properties"]) == ["warning"]
    assert {name for name in schemas if words.search(name)} == {"ActivityRisk"}
