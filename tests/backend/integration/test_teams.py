"""Teams in an activity (T-W8.04, ADR 0030): the switch, the suggestion, confirming, the result and
the hidden ratings.

The data is committed, because confirming is tested against other transactions, and removed
afterwards.
"""

import os
import re
from collections import Counter
from collections.abc import Iterator, Sequence
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from secrets import token_urlsafe
from time import monotonic, sleep
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from redis.exceptions import RedisError
from sqlalchemy import text
from sqlalchemy.orm import Session
from structlog.testing import capture_logs

from gatherx.core.database import get_engine
from gatherx.core.redis_client import get_redis
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.main import app
from gatherx.ml.grouping import HillClimbResult, Problem, hill_climb
from gatherx.ml.ratings import Rating, rate
from gatherx.modules.account import service as account
from gatherx.modules.activities import service as activities
from gatherx.modules.grouping import repository as grouping_repository
from gatherx.modules.grouping import service as grouping
from gatherx.modules.users import service as users
from gatherx.outbox import service as outbox
from gatherx.worker import dispatch as worker

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1", reason="Requires PostgreSQL and Redis"
    ),
]
API = "/api/v1"
HOUR = timedelta(hours=1)
DAY = timedelta(days=1)
LEVELS = ("beginner", "intermediate", "advanced")
OFF = {
    "version": 0,
    "confirmed_at": None,
    "teams": None,
    "without_team": None,
    "roster_token": None,
    "can_edit": False,
    "places": None,
    "can_set_result": False,
}
START = {"beginner": 20.0, "intermediate": 25.0, "advanced": 30.0}


def _error(response: Response) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


def _ok(response: Response) -> dict[str, Any]:
    assert response.status_code in (200, 201), response.text
    found: dict[str, Any] = response.json()
    return found


def _names(people: Sequence[dict[str, Any]]) -> list[str]:
    return [person["display_name"] for person in people]


def _by_team(answer: dict[str, Any]) -> list[list[str]]:
    return [_names(team["members"]) for team in answer["teams"]]


@dataclass
class Scene:
    client: TestClient
    secret: str
    people: list[UUID] = field(default_factory=list)
    activities: list[UUID] = field(default_factory=list)
    venues: list[UUID] = field(default_factory=list)

    def sql(self, statement: str, **values: object) -> list[Any]:
        """Run one statement and commit it; the rows, if it returns any."""
        with get_engine().begin() as conn:
            result = conn.execute(text(statement), values)
            return list(result) if result.returns_rows else []

    def value(self, statement: str, **values: object) -> Any:
        [(found,)] = self.sql(statement, **values)
        return found

    def person(self, name: str = "Dana") -> UUID:
        user_id = uuid4()
        self.people.append(user_id)
        self.sql(
            "INSERT INTO users (id, email, password_hash, display_name, username,"
            " email_verified_at) VALUES (:id, :email, 'fixture', :name, :username, now())",
            id=user_id,
            email=f"{user_id.hex}@example.test",
            name=name,
            username=f"t{user_id.hex[:12]}",
        )
        return user_id

    def activity(
        self,
        host: UUID,
        *,
        starts: timedelta = DAY,
        status: str = "published",
        category: str = "sports",
        level: str = "all_levels",
        places: int = 10,
        waitlist: int = 5,
        teams: bool = True,
        visibility: str = "public",
    ) -> UUID:
        activity_id, venue_id = uuid4(), uuid4()
        self.activities.append(activity_id)
        self.venues.append(venue_id)
        self.sql(
            "INSERT INTO venues (id, name, address, area_id, created_by, location) SELECT"
            " :id, :name, '7 Jalan Rahsia', id, :host, 'SRID=4326;POINT(101.62 3.11)' FROM regions"
            " WHERE code = 'my-sgr-petaling-jaya'",
            id=venue_id,
            name=f"Hall {venue_id.hex[:6]}",
            host=host,
        )
        start = datetime.now(UTC) + starts
        self.sql(
            "INSERT INTO activities (id, organiser_id, category_id, venue_id, public_slug, title,"
            " description, time_range, min_players, max_players, waitlist_capacity,"
            " fee_minor_units, status, level, teams_enabled, visibility) SELECT :id, :host, id,"
            " :venue, :slug, 'Doubles', '', tstzrange(:starts, :ends), 1, :places, :waitlist, 0,"
            " :status, :level, :teams, :visibility FROM categories WHERE code = :category",
            id=activity_id,
            host=host,
            venue=venue_id,
            slug=activity_id.hex[:10],
            starts=start,
            ends=start + 2 * HOUR,
            places=places,
            waitlist=waitlist,
            status=status,
            level=level,
            teams=teams,
            visibility=visibility,
            category=category,
        )
        return activity_id

    def book(
        self,
        activity_id: UUID,
        user_id: UUID,
        level: str | None = "intermediate",
        *,
        status: str = "confirmed",
        offer: timedelta = HOUR,
    ) -> UUID:
        rsvp_id = uuid4()
        now = datetime.now(UTC)
        self.sql(
            "INSERT INTO rsvps (id, activity_id, user_id, status, is_organiser, time_range,"
            " queued_at, confirmed_at, offer_expires_at, level) SELECT :id, a.id, :user, :status,"
            " a.organiser_id = :user, a.time_range, now() - interval '2 days', :confirmed,"
            " :offered, :level FROM activities a WHERE a.id = :activity",
            id=rsvp_id,
            activity=activity_id,
            user=user_id,
            status=status,
            confirmed=now - DAY if status == "confirmed" else None,
            offered=now + offer if status == "offered" else None,
            level=level,
        )
        return rsvp_id

    def group(self, activity_id: UUID, *names: str, level: str = "intermediate") -> list[UUID]:
        """New people with a confirmed seat; their RSVP ids."""
        return [self.book(activity_id, self.person(name), level) for name in names]

    def played(self, activity_id: UUID, *teams: Sequence[UUID]) -> None:
        """These accounts were in these teams of an activity, confirmed an hour ago."""
        self.sql(
            "INSERT INTO team_formations VALUES (:id, :count, 1, now() - interval '1 hour')",
            id=activity_id,
            count=len(teams),
        )
        for number, team in enumerate(teams, 1):
            for user_id in team:
                self.sql(
                    "INSERT INTO team_members VALUES (:id, :user, :team)",
                    id=activity_id,
                    user=user_id,
                    team=number,
                )

    def call(
        self, method: str, path: str, user_id: UUID, body: object = None, key: str | None = None
    ) -> Response:
        token = issue_access_token(user_id, self.secret, datetime.now(UTC))
        headers = {"Authorization": f"Bearer {token}"} | ({"Idempotency-Key": key} if key else {})
        response: Response = self.client.request(method, f"{API}{path}", headers=headers, json=body)
        return response

    def teams(self, activity_id: UUID, viewer: UUID) -> dict[str, Any]:
        return _ok(self.call("GET", f"/activities/{activity_id}/teams", viewer))

    def suggest(self, activity_id: UUID, host: UUID, count: int = 2) -> Response:
        path = f"/activities/{activity_id}/teams/suggestion"
        return self.call("POST", path, host, {"team_count": count})

    def token(self, activity_id: UUID) -> str:
        """The roster token the host would read now."""
        host = self.value("SELECT organiser_id FROM activities WHERE id = :id", id=activity_id)
        return self.teams(activity_id, host)["roster_token"] or "none"

    def confirm(
        self,
        activity_id: UUID,
        host: UUID,
        *teams: Sequence[UUID],
        version: int = 0,
        token: str | None = None,
    ) -> Response:
        """Without a token: as a host who has just read the teams again."""
        body = {
            "version": version,
            "roster_token": token or self.token(activity_id),
            "teams": [[str(rsvp_id) for rsvp_id in team] for team in teams],
        }
        return self.call("PUT", f"/activities/{activity_id}/teams", host, body)

    def user_of(self, rsvp_id: UUID) -> UUID:
        found = self.value("SELECT user_id FROM rsvps WHERE id = :id", id=rsvp_id)
        assert isinstance(found, UUID)
        return found

    def leave(self, rsvp_id: UUID) -> None:
        version = self.value("SELECT version FROM rsvps WHERE id = :id", id=rsvp_id)
        path = f"/rsvps/{rsvp_id}/cancel"
        _ok(self.call("POST", path, self.user_of(rsvp_id), {"version": version}))

    def join(self, activity_id: UUID, user_id: UUID, level: str = "beginner") -> UUID:
        version = self.value("SELECT version FROM activities WHERE id = :id", id=activity_id)
        body = {"version": version, "level": level}
        path = f"/activities/{activity_id}/rsvps"
        joined = _ok(self.call("POST", path, user_id, body, key=uuid4().hex))
        assert joined["status"] == "confirmed"
        return UUID(joined["id"])

    def patch(self, activity_id: UUID, host: UUID, **changes: object) -> Response:
        version = self.value("SELECT version FROM activities WHERE id = :id", id=activity_id)
        return self.call(
            "PATCH", f"/activities/{activity_id}", host, {"version": version} | changes
        )

    def notices(self, activity_id: UUID) -> list[str]:
        """The keys of the chat notices about teams that were asked for."""
        rows = self.sql(
            "SELECT idempotency_key FROM outbox_events WHERE event_type = 'chat.system_message'"
            " AND payload->>'code' = 'teams_confirmed' AND aggregate_id = :id"
            " ORDER BY idempotency_key",
            id=activity_id,
        )
        return [row.idempotency_key.removeprefix(f"{activity_id}:") for row in rows]

    def result(
        self, activity_id: UUID, host: UUID, places: Sequence[int] | None, version: int = 1
    ) -> Response:
        body = {"version": version, "places": places}
        return self.call("PUT", f"/activities/{activity_id}/teams/result", host, body)

    def match(
        self,
        *teams: Sequence[UUID],
        places: Sequence[int] | None,
        starts: timedelta = -27 * HOUR,
        level: str = "intermediate",
        **options: Any,
    ) -> UUID:
        """An activity of two hours where these accounts were in these teams, with a result. By
        default it ended 25 hours ago, so its attendance is about to be closed."""
        activity_id = self.activity(self.person("Host"), starts=starts, **options)
        for user_id in (user_id for team in teams for user_id in team):
            self.book(activity_id, user_id, level)
        self.sql(
            "UPDATE rsvps SET confirmed_at = now() - interval '30 days' WHERE activity_id = :id",
            id=activity_id,
        )
        self.played(activity_id, *teams)
        self.sql(
            "UPDATE team_formations SET places = :places WHERE activity_id = :id",
            places=places,
            id=activity_id,
        )
        return activity_id

    def label(self, activity_id: UUID, user_id: UUID, label: str) -> None:
        self.sql(
            "INSERT INTO attendance_labels (id, rsvp_id, label, label_version, source, created_at)"
            " SELECT gen_random_uuid(), id, :label, 1, 'organiser', now() FROM rsvps"
            " WHERE activity_id = :activity AND user_id = :user",
            label=label,
            activity=activity_id,
            user=user_id,
        )

    def close(self, *activity_ids: UUID) -> list[tuple[str, str | None]]:
        """Let the worker close the attendance; the state and error of each job."""
        for activity_id in activity_ids:
            self.sql(
                "INSERT INTO scheduled_tasks (id, kind, activity_id, due_at, idempotency_key)"
                " SELECT gen_random_uuid(), 'label_finalise', id, upper(time_range)"
                " + interval '24 hours', id || ':label_finalise:v' || schedule_version"
                " FROM activities WHERE id = :id ON CONFLICT (idempotency_key) DO UPDATE"
                " SET status = 'pending', next_attempt_at = NULL",
                id=activity_id,
            )
        worker.drain_scheduled()
        rows = self.sql(
            "SELECT status, last_error FROM scheduled_tasks WHERE kind = 'label_finalise'"
            " AND activity_id = ANY(:ids)",
            ids=list(activity_ids),
        )
        return [(row.status, row.last_error) for row in rows]

    def ratings(self, *people: UUID) -> dict[UUID, Rating]:
        """The rating of each of these people that has one; for one category and level only."""
        rows = self.sql(
            "SELECT user_id, mu, sigma FROM skill_ratings WHERE user_id = ANY(:ids)",
            ids=list(people),
        )
        found = {row.user_id: Rating(row.mu, row.sigma) for row in rows}
        assert len(found) == len(rows)
        return found

    def rated(self, activity_id: UUID) -> bool:
        return bool(
            self.value(
                "SELECT rated_at IS NOT NULL FROM team_formations WHERE activity_id = :id",
                id=activity_id,
            )
        )

    def clear(self) -> None:
        own = {"people": self.people, "activities": self.activities, "venues": self.venues}
        mine = "activity_id = ANY(:activities)"
        seats = f"(SELECT id FROM rsvps WHERE {mine})"
        hosted = "id = ANY(:activities) OR organiser_id = ANY(:people)"
        for statement in (
            "DELETE FROM outbox_events",
            "DELETE FROM scheduled_tasks",
            "DELETE FROM notifications WHERE user_id = ANY(:people)",
            "DELETE FROM skill_ratings WHERE user_id = ANY(:people)",
            f"DELETE FROM attendance_events WHERE rsvp_id IN {seats}",
            f"DELETE FROM attendance_labels WHERE rsvp_id IN {seats}",
            f"DELETE FROM rsvp_status_history WHERE rsvp_id IN {seats}",
            f"DELETE FROM rsvps WHERE {mine}",
            f"DELETE FROM activities WHERE {hosted}",
            "DELETE FROM venues WHERE id = ANY(:venues) OR created_by = ANY(:people)",
            "DELETE FROM rsvp_request_receipts WHERE user_id = ANY(:people)",
            "DELETE FROM users WHERE id = ANY(:people)",
        ):
            with get_engine().begin() as conn:
                bound = {name: ids for name, ids in own.items() if f":{name}" in statement}
                conn.execute(text(statement), bound)


@pytest.fixture
def scene() -> Iterator[Scene]:
    secret = token_urlsafe(48)
    app.dependency_overrides[get_signing_key] = lambda: secret
    try:
        with TestClient(app) as client:
            state = Scene(client, secret)
            state.clear()
            try:
                yield state
            finally:
                state.clear()
    finally:
        app.dependency_overrides.pop(get_signing_key)


@pytest.fixture
def problems(monkeypatch: pytest.MonkeyPatch) -> list[Problem]:
    """What the search was asked, for every suggestion; one candidate is enough here."""
    asked: list[Problem] = []

    def spy(problem: Problem, seed: int, *, evaluation_budget: int) -> HillClimbResult:
        assert evaluation_budget == 15_680
        asked.append(problem)
        return hill_climb(problem, seed, evaluation_budget=1)

    monkeypatch.setattr(grouping, "hill_climb", spy)
    return asked


def _post_notices(monkeypatch: pytest.MonkeyPatch) -> int:
    """Post the queued chat notices as the worker would, and nothing else."""
    monkeypatch.setattr(
        worker,
        "dispatch",
        lambda queue, consume, **_: outbox.dispatch(queue, consume, kind="chat.system_message"),
    )
    return worker.drain_outbox()


def _waiting(count: int) -> None:
    """Wait until this many sessions of the test database wait for a row."""
    query = (
        "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()"
        " AND wait_event_type = 'Lock'"
    )
    deadline = monotonic() + 10
    with get_engine().connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
        while conn.execute(text(query)).scalar_one() < count:
            assert monotonic() < deadline, "nobody waits for the lock"
            sleep(0.02)


# --- The switch ------------------------------------------------------------------------------


def _new_activity(scene: Scene, host: UUID, **changes: object) -> dict[str, object]:
    starts = datetime.now(UTC) + DAY
    category = changes.pop("category", "sports")
    return {
        "category_id": str(
            scene.value("SELECT id FROM categories WHERE code = :code", code=category)
        ),
        "title": "Doubles",
        "starts_at": starts.isoformat(),
        "ends_at": (starts + HOUR).isoformat(),
        "min_players": 2,
        "max_players": 4,
        "venue": {
            "name": f"Hall {host.hex[:6]}",
            "address": "7 Jalan Rahsia",
            "latitude": 3.11,
            "longitude": 101.62,
        },
    } | changes


def test_the_host_turns_teams_on_when_creating_and_everyone_can_see_the_switch(
    scene: Scene,
) -> None:
    host, visitor = scene.person(), scene.person()
    body = _new_activity(scene, host, teams_enabled=True)
    created = _ok(scene.call("POST", "/activities", host, body, key="with-teams"))
    assert created["teams_enabled"] is True
    replayed = _ok(scene.call("POST", "/activities", host, body, key="with-teams"))
    assert replayed["id"] == created["id"]
    path = f"/activities/{created['id']}"
    _ok(scene.call("POST", f"{path}/publish", host, {"version": created["version"]}))
    assert _ok(scene.call("GET", path, visitor))["teams_enabled"] is True


def test_a_client_that_does_not_know_teams_creates_and_edits_as_before(scene: Scene) -> None:
    host = scene.person()
    created = _ok(scene.call("POST", "/activities", host, _new_activity(scene, host)))
    assert created["teams_enabled"] is False
    activity = scene.activity(host)
    edited = _ok(scene.patch(activity, host, title="Mixed doubles"))
    assert (edited["title"], edited["teams_enabled"]) == ("Mixed doubles", True)


@pytest.mark.parametrize("wrong", [{"max_players": 3}, {"category": "food-drink"}])
def test_teams_need_a_category_with_levels_and_four_places(
    scene: Scene, wrong: dict[str, object]
) -> None:
    host = scene.person()
    body = _new_activity(scene, host, teams_enabled=True, **wrong)
    assert _error(scene.call("POST", "/activities", host, body)) == (422, "VALIDATION_FAILED")
    places = wrong.get("max_players", 10)
    category = wrong.get("category", "sports")
    assert isinstance(places, int) and isinstance(category, str)
    activity = scene.activity(host, teams=False, places=places, category=category)
    refused = scene.patch(activity, host, teams_enabled=True)
    assert _error(refused) == (422, "VALIDATION_FAILED")
    assert scene.value("SELECT teams_enabled FROM activities WHERE id = :id", id=activity) is False


def test_the_host_changes_the_switch_until_the_start(scene: Scene) -> None:
    host = scene.person()
    activity = scene.activity(host, teams=False)
    assert _ok(scene.patch(activity, host, teams_enabled=True))["teams_enabled"] is True
    assert _ok(scene.patch(activity, host, teams_enabled=False))["teams_enabled"] is False
    assert _error(scene.patch(activity, host, teams_enabled=None))[0] == 422
    for on in (True, False):
        started = scene.activity(host, teams=on, starts=-HOUR)
        refused = scene.patch(started, host, teams_enabled=not on)
        assert _error(refused) == (409, "VALIDATION_FAILED")
        # The same value again is no change, so a form that sends every field still works.
        same = _ok(scene.patch(started, host, teams_enabled=on, title="Still on"))
        assert (same["teams_enabled"], same["title"]) == (on, "Still on")


def test_an_edit_that_makes_teams_impossible_turns_them_off(scene: Scene) -> None:
    host = scene.person()
    activity = scene.activity(host)
    refused = scene.patch(activity, host, max_players=3, teams_enabled=True)
    assert _error(refused) == (422, "VALIDATION_FAILED")
    smaller = _ok(scene.patch(activity, host, max_players=3))
    assert (smaller["max_players"], smaller["teams_enabled"]) == (3, False)
    draft = scene.activity(host, status="draft")
    other = scene.value("SELECT id FROM categories WHERE code = 'food-drink'")
    moved = _ok(scene.patch(draft, host, category_id=str(other)))
    assert (moved["asks_level"], moved["teams_enabled"]) == (False, False)
    # Once the activity has started the switch is fixed, whatever else changes.
    started = scene.activity(host, starts=-HOUR)
    assert _ok(scene.patch(started, host, max_players=3))["teams_enabled"] is True


# --- Who sees what ---------------------------------------------------------------------------


def test_before_the_host_confirms_only_the_host_sees_who_needs_a_team(scene: Scene) -> None:
    host = scene.person("Host")
    activity = scene.activity(host)
    ben, ada = scene.group(activity, "Ben", "ada")
    own = scene.book(activity, host, None)
    offered = scene.person("Olga")
    scene.book(activity, offered, status="offered")
    seen = scene.teams(activity, host)
    assert (seen["version"], seen["confirmed_at"], seen["teams"]) == (0, None, None)
    assert seen["can_edit"] is True
    assert seen["without_team"] == [
        {
            "rsvp_id": str(rsvp_id),
            "display_name": name,
            "is_deleted": False,
            "is_organiser": rsvp_id == own,
        }
        for rsvp_id, name in ((ada, "ada"), (ben, "Ben"), (own, "Host"))
    ]
    for viewer in (scene.user_of(ada), offered):
        assert scene.teams(activity, viewer) == OFF


def test_inv29_who_can_read_the_teams_and_what_they_show(scene: Scene) -> None:
    host = scene.person("Host")
    activity = scene.activity(host)
    beginners = scene.group(activity, "Ada", "Ben", level="beginner")
    advanced = scene.group(activity, "Cai", "Dan", level="advanced")
    offered, late, waiting, left, visitor = (scene.person(name) for name in "OLWXV")
    scene.book(activity, offered, "advanced", status="offered")
    scene.book(activity, late, "advanced", status="offered", offer=-HOUR)
    scene.leave(scene.book(activity, left, "advanced"))
    scene.book(activity, waiting, "advanced", status="waitlisted")
    pairs = [[beginners[0], advanced[1]], [beginners[1], advanced[0]]]
    confirmed = scene.confirm(activity, host, *pairs)
    assert _ok(confirmed)["without_team"] == []
    path = f"/activities/{activity}/teams"
    answers = [confirmed, scene.call("GET", path, host), scene.suggest(activity, host)]
    for viewer in (scene.user_of(beginners[0]), offered):
        answers.append(scene.call("GET", path, viewer))
        seen = _ok(answers[-1])
        assert _by_team(seen) == [["Ada", "Dan"], ["Ben", "Cai"]]
        assert (seen["version"], seen["without_team"], seen["can_edit"]) == (1, None, False)
    for answer in answers:
        # Nothing about anybody's level or strength, for the host either.
        assert not any(level in answer.text for level in LEVELS), answer.text
        for team in _ok(answer)["teams"]:
            assert set(team) == {"team_no", "members"}
            for member in team["members"]:
                assert set(member) == {"rsvp_id", "display_name", "is_deleted", "is_organiser"}
    for outsider in (late, waiting, left, visitor):
        assert _error(scene.call("GET", path, outsider)) == (403, "PERMISSION_DENIED")
    assert scene.client.get(f"{API}{path}").status_code == 401
    for hidden in (
        scene.activity(host, visibility="invite_only"),
        scene.activity(host, status="draft"),
        uuid4(),
    ):
        answer = scene.call("GET", f"/activities/{hidden}/teams", visitor)
        assert _error(answer) == (404, "ACTIVITY_NOT_FOUND")


def test_only_the_host_suggests_and_confirms(scene: Scene) -> None:
    host, visitor = scene.person(), scene.person()
    activity = scene.activity(host)
    people = scene.group(activity, "Ada", "Ben", "Cai", "Dan")
    for other in (scene.user_of(people[0]), visitor):
        assert _error(scene.suggest(activity, other)) == (403, "PERMISSION_DENIED")
        refused = scene.confirm(activity, other, people[:2], people[2:])
        assert _error(refused) == (403, "PERMISSION_DENIED")
    assert scene.teams(activity, host)["teams"] is None


def test_teams_are_locked_while_off_and_before_and_after_the_activity(scene: Scene) -> None:
    host = scene.person()
    cases = {
        "TEAMS_LOCKED": [
            scene.activity(host, teams=False),
            scene.activity(host, status="draft"),
            scene.activity(host, starts=-3 * HOUR),
            scene.activity(host, starts=-3 * HOUR, status="completed"),
        ],
        "ACTIVITY_CANCELLED": [scene.activity(host, status="cancelled")],
    }
    for code, found in cases.items():
        for activity in found:
            seats = scene.group(activity, "Ada", "Ben", "Cai", "Dan")
            assert _error(scene.suggest(activity, host)) == (409, code)
            assert _error(scene.confirm(activity, host, seats[:2], seats[2:])) == (409, code)
            assert scene.teams(activity, host)["can_edit"] is False
    assert scene.teams(cases["TEAMS_LOCKED"][0], host) == OFF
    # While it runs, late changes are still possible.
    running = scene.activity(host, starts=-HOUR)
    seats = scene.group(running, "Ada", "Ben", "Cai", "Dan")
    assert _ok(scene.suggest(running, host))
    assert _ok(scene.confirm(running, host, seats[:2], seats[2:]))["version"] == 1


def test_teams_stay_readable_after_the_end_and_go_with_a_cancellation(scene: Scene) -> None:
    host = scene.person()
    activity = scene.activity(host)
    seats = scene.group(activity, "Ada", "Ben", "Cai", "Dan")
    _ok(scene.confirm(activity, host, seats[:2], seats[2:]))
    member = scene.user_of(seats[0])
    for status in ("published", "completed"):
        scene.sql(
            "UPDATE activities SET status = :status, time_range = tstzrange(now()"
            " - interval '3 hours', now() - interval '1 hour') WHERE id = :id",
            status=status,
            id=activity,
        )
        assert _by_team(scene.teams(activity, member)) == [["Ada", "Ben"], ["Cai", "Dan"]]
    other = scene.activity(host)
    seats = scene.group(other, "Ada", "Ben", "Cai", "Dan")
    _ok(scene.confirm(other, host, seats[:2], seats[2:]))
    member = scene.user_of(seats[0])
    _ok(scene.call("POST", f"/activities/{other}/cancel", host, {"version": 1, "reason": "Rain"}))
    assert scene.teams(other, host) == OFF
    refused = scene.call("GET", f"/activities/{other}/teams", member)
    assert _error(refused) == (403, "PERMISSION_DENIED")


def test_turning_teams_off_hides_them_and_on_again_brings_them_back(scene: Scene) -> None:
    host = scene.person()
    activity = scene.activity(host)
    seats = scene.group(activity, "Ada", "Ben", "Cai", "Dan")
    confirmed = _ok(scene.confirm(activity, host, seats[:2], seats[2:]))
    member = scene.user_of(seats[0])
    _ok(scene.patch(activity, host, teams_enabled=False))
    assert scene.teams(activity, host) == scene.teams(activity, member) == OFF
    _ok(scene.patch(activity, host, teams_enabled=True))
    assert scene.teams(activity, host) == confirmed
    assert _by_team(scene.teams(activity, member)) == [["Ada", "Ben"], ["Cai", "Dan"]]


# --- The suggestion --------------------------------------------------------------------------


@pytest.mark.parametrize(("people", "count"), [(4, 2), (7, 3), (10, 5), (11, 4)])
def test_inv14_a_suggestion_has_every_confirmed_person_once_in_even_teams(
    scene: Scene, people: int, count: int
) -> None:
    host = scene.person("Host")
    activity = scene.activity(host, places=20)
    seats = [scene.book(activity, host, None)]
    for number in range(people - 1):
        seats += scene.group(activity, f"P{number:02}", level=LEVELS[number % 3])
    scene.book(activity, scene.person("Waiting"), status="waitlisted")
    scene.book(activity, scene.person("Offered"), status="offered")
    teams = _ok(scene.suggest(activity, host, count))["teams"]
    assert [team["team_no"] for team in teams] == list(range(1, count + 1))
    placed = [member["rsvp_id"] for team in teams for member in team["members"]]
    assert sorted(placed) == sorted(map(str, seats))
    small, extra = divmod(people, count)
    sizes = Counter(len(team["members"]) for team in teams)
    assert sizes == Counter({small + 1: extra, small: count - extra} if extra else {small: count})
    # Nothing is saved and nobody is told.
    seen = scene.teams(activity, host)
    assert (seen["version"], seen["teams"], len(seen["without_team"])) == (0, None, people)
    assert scene.notices(activity) == []


def test_a_suggestion_spreads_the_levels(scene: Scene) -> None:
    host = scene.person()
    activity = scene.activity(host)
    strong = scene.group(activity, "Ada", "Ben", "Cai", "Dan", level="advanced")
    scene.group(activity, "Eve", "Fay", "Gus", "Hal", level="beginner")
    for team in _ok(scene.suggest(activity, host))["teams"]:
        assert sum(member["rsvp_id"] in map(str, strong) for member in team["members"]) == 2


@pytest.mark.parametrize(("level", "unset"), [("all_levels", 25_000), ("advanced", 30_000)])
def test_a_person_without_a_level_counts_as_the_activitys(
    scene: Scene, problems: list[Problem], level: str, unset: int
) -> None:
    host = scene.person()
    activity = scene.activity(host, level=level)
    scene.book(activity, host, None)
    scene.book(activity, scene.person(), None)  # from before levels
    for own in LEVELS:
        scene.group(activity, own, level=own)
    _ok(scene.suggest(activity, host))
    assert sorted(problems[0].ratings) == sorted([20_000, 25_000, 30_000, unset, unset])


def test_only_real_teammates_of_completed_activities_in_the_category_are_kept_apart(
    scene: Scene, problems: list[Problem]
) -> None:
    host = scene.person()
    ada, ben, cai, dan = (scene.person(name) for name in ("Ada", "Ben", "Cai", "Dan"))
    everyone = (ada, ben, cai, dan)
    activity = scene.activity(host)
    for person in everyone:
        scene.book(activity, person)

    def pairs() -> int:
        _ok(scene.suggest(activity, host))
        return len(problems[-1].teammate_pairs)

    # None of these counts: another category, not completed, teams off, a cancelled activity.
    for days, options in enumerate(
        (
            {"category": "tabletop-games", "status": "completed"},
            {"status": "published"},
            {"status": "completed", "teams": False},
            {"status": "cancelled"},
        ),
        start=2,
    ):
        other = scene.activity(host, starts=-days * DAY, **options)  # type: ignore[arg-type]
        for person in everyone:
            scene.book(other, person)
        scene.played(other, (ada, ben), (cai, dan))
    assert pairs() == 0

    past = scene.activity(host, starts=-9 * DAY, status="completed")
    seats = {person: scene.book(past, person) for person in everyone}
    scene.played(past, (ada, ben), (cai, dan))
    assert pairs() == 2
    # Dan had left that one, and Ben left and came back after the teams were confirmed.
    scene.sql("UPDATE rsvps SET status = 'cancelled' WHERE id = :id", id=seats[dan])
    assert pairs() == 1
    scene.sql("UPDATE rsvps SET confirmed_at = now() WHERE id = :id", id=seats[ben])
    assert pairs() == 0


def test_earlier_teammates_are_kept_apart_when_the_levels_allow_it(scene: Scene) -> None:
    host = scene.person()
    ada, ben, cai, dan = (scene.person(name) for name in ("Ada", "Ben", "Cai", "Dan"))
    past = scene.activity(host, starts=-DAY, status="completed")
    activity = scene.activity(host)
    for person in (ada, ben, cai, dan):
        scene.book(past, person)
        scene.book(activity, person)
    scene.played(past, (ada, ben), (cai, dan))
    for _ in range(6):
        teams = _by_team(_ok(scene.suggest(activity, host)))
        assert {"Ada", "Ben"} not in [set(team) for team in teams]


def test_the_order_of_teams_and_people_says_nothing_about_strength(
    scene: Scene, problems: list[Problem]
) -> None:
    places = set()
    for host in (scene.person(), scene.person()):  # a host may ask 30 times
        activity = scene.activity(host)
        scene.group(activity, "Zoe", level="advanced")
        scene.group(activity, "Ada", "Ben", "Cai", level="beginner")
        for _ in range(30):
            teams = _by_team(_ok(scene.suggest(activity, host)))
            [place] = [(n, team.index("Zoe")) for n, team in enumerate(teams) if "Zoe" in team]
            places.add(place)
    assert places == {(0, 0), (0, 1), (1, 0), (1, 1)}
    # The search always has the strongest person first: the order is changed after it.
    assert {problem.ratings.count(30_000) for problem in problems} == {1}
    # Confirmed teams list people by name, whatever order the host sends.
    seats = {row["display_name"]: UUID(row["rsvp_id"]) for row in _everyone(scene, activity, host)}
    first, second = [seats["Zoe"], seats["Ben"]], [seats["Cai"], seats["Ada"]]
    assert _by_team(_ok(scene.confirm(activity, host, first, second))) == [
        ["Ben", "Zoe"],
        ["Ada", "Cai"],
    ]


def _everyone(scene: Scene, activity_id: UUID, host: UUID) -> list[dict[str, Any]]:
    seen = scene.teams(activity_id, host)
    people = [member for team in seen["teams"] or [] for member in team["members"]]
    return people + list(seen["without_team"])


def test_a_suggestion_needs_enough_people(scene: Scene) -> None:
    host = scene.person()
    activity = scene.activity(host)
    scene.group(activity, "Ada", "Ben", "Cai")
    scene.book(activity, scene.person(), status="offered")
    assert _error(scene.suggest(activity, host)) == (409, "TEAMS_TOO_FEW_PEOPLE")
    scene.group(activity, "Dan", "Eve")
    assert _error(scene.suggest(activity, host, 3)) == (409, "TEAMS_TOO_FEW_PEOPLE")
    assert len(_ok(scene.suggest(activity, host, 2))["teams"]) == 2
    for wrong in (0, 1, 51, "2", None):
        body = {"team_count": wrong}
        answer = scene.call("POST", f"/activities/{activity}/teams/suggestion", host, body)
        assert _error(answer) == (422, "VALIDATION_FAILED")


def test_a_host_gets_30_suggestions_in_ten_minutes(
    scene: Scene, problems: list[Problem], monkeypatch: pytest.MonkeyPatch
) -> None:
    host, other = scene.person(), scene.person()
    first, second, theirs = scene.activity(host), scene.activity(host), scene.activity(other)
    for activity in (first, theirs):
        seats = scene.group(activity, "Ada", "Ben", "Cai", "Dan")
    # What is refused before the search does not count.
    assert _error(scene.suggest(second, host)) == (409, "TEAMS_TOO_FEW_PEOPLE")
    seats = scene.group(second, "Eve", "Fay", "Gus", "Hal")
    for number in range(30):
        _ok(scene.suggest(first if number % 2 else second, host))
    # The limit is the host's, for all their activities, and no search runs past it.
    for activity in (first, second):
        assert _error(scene.suggest(activity, host)) == (429, "RATE_LIMITED")
    assert len(problems) == 30
    _ok(scene.suggest(theirs, other))
    # The host can still make the teams without a suggestion.
    assert _ok(scene.confirm(second, host, seats[:2], seats[2:]))["version"] == 1
    # Asking again does not make the wait longer.
    redis, key = get_redis(), f"gatherx:teams:suggestion:{host}"
    assert 0 < redis.ttl(key) <= 600  # type: ignore[operator]
    redis.expire(key, 5)
    assert _error(scene.suggest(first, host)) == (429, "RATE_LIMITED")
    assert 0 < redis.ttl(key) <= 5  # type: ignore[operator]
    redis.delete(key)
    _ok(scene.suggest(first, host))

    def down(*_: object) -> None:
        raise RedisError("down")

    monkeypatch.setattr(redis, "eval", down)
    assert _error(scene.suggest(first, host)) == (503, "SERVICE_UNAVAILABLE")


# --- Confirming ------------------------------------------------------------------------------


def test_confirming_shows_the_teams_and_tells_the_chat_once(
    scene: Scene, monkeypatch: pytest.MonkeyPatch
) -> None:
    host = scene.person("Host")
    activity = scene.activity(host)
    ada, ben, cai, dan, eve = scene.group(activity, "Ada", "Ben", "Cai", "Dan", "Eve")
    before = datetime.now(UTC)
    # The host may make the teams uneven.
    first = _ok(scene.confirm(activity, host, [eve, ada, ben], [dan, cai]))
    assert _by_team(first) == [["Ada", "Ben", "Eve"], ["Cai", "Dan"]]
    assert (first["version"], first["without_team"], first["can_edit"]) == (1, [], True)
    assert before <= datetime.fromisoformat(first["confirmed_at"]) <= datetime.now(UTC)
    assert scene.notices(activity) == ["chat.teams_confirmed:1"]
    # A repeated request, for example after a lost answer, changes nothing.
    assert _ok(scene.confirm(activity, host, [ada, ben, eve], [cai, dan])) == first
    assert scene.notices(activity) == ["chat.teams_confirmed:1"]

    assert _post_notices(monkeypatch) == 1
    member = scene.user_of(ada)
    messages = _ok(scene.call("GET", f"/activities/{activity}/messages", member))["items"]
    assert [(m["kind"], m["system_code"], m["system_params"]) for m in messages] == [
        ("system", "teams_confirmed", None)
    ]
    [chat] = _ok(scene.call("GET", "/chats", member))["items"]
    assert (chat["unread_count"], chat["last_message"]["system_code"]) == (1, "teams_confirmed")
    # No push and no email.
    assert scene.sql("SELECT 1 FROM notifications WHERE activity_id = :id", id=activity) == []
    queued = "SELECT count(*) FROM outbox_events WHERE event_type IN ('notification.send',"
    assert scene.value(f"{queued} 'notification.deliver', 'email.send')") == 0

    second = _ok(scene.confirm(activity, host, [ada, cai], [ben, dan, eve], version=1))
    assert _by_team(second) == [["Ada", "Cai"], ["Ben", "Dan", "Eve"]]
    assert second["version"] == 2
    assert scene.notices(activity) == ["chat.teams_confirmed:1", "chat.teams_confirmed:2"]


def test_inv14_confirmed_teams_have_every_person_exactly_once(scene: Scene) -> None:
    host = scene.person()
    activity = scene.activity(host)
    ada, ben, cai, dan = scene.group(activity, "Ada", "Ben", "Cai", "Dan")
    waiting = scene.book(activity, scene.person(), status="waitlisted")
    offered = scene.book(activity, scene.person(), status="offered")
    [elsewhere] = scene.group(scene.activity(host), "Eve")
    wrong: list[tuple[int, str, list[list[UUID]]]] = [
        (422, "VALIDATION_FAILED", [[ada, ben], [cai, dan, ada]]),  # twice
        (422, "VALIDATION_FAILED", [[ada, ben, cai, dan], []]),  # an empty team
        (422, "VALIDATION_FAILED", [[ada, ben, cai, dan]]),  # one team
        (409, "TEAMS_OUT_OF_DATE", [[ada, ben], [cai]]),  # somebody is missing
        (409, "TEAMS_OUT_OF_DATE", [[ada, ben], [cai, dan, waiting]]),
        (409, "TEAMS_OUT_OF_DATE", [[ada, ben], [cai, dan, offered]]),
        (409, "TEAMS_OUT_OF_DATE", [[ada, ben], [cai, elsewhere]]),
        (409, "TEAMS_OUT_OF_DATE", [[ada, ben], [cai, dan, uuid4()]]),
        (409, "TEAMS_TOO_FEW_PEOPLE", [[ada], [ben], [cai, dan]]),  # more than one per two people
    ]
    for status, code, teams in wrong:
        assert _error(scene.confirm(activity, host, *teams)) == (status, code), teams
    stale = scene.confirm(activity, host, [ada, ben], [cai, dan], version=1)
    assert _error(stale) == (409, "TEAMS_OUT_OF_DATE")
    path = f"/activities/{activity}/teams"
    good: dict[str, object] = {
        "version": 0,
        "roster_token": scene.token(activity),
        "teams": [[str(ada), str(ben)], [str(cai), str(dan)]],
    }
    malformed: list[dict[str, object]] = [
        {name: value for name, value in good.items() if name != missing} for missing in good
    ]
    malformed += [
        good | {"version": -1},
        good | {"roster_token": None},
        good | {"roster_token": ""},
        good | {"roster_token": "a" * 65},
        good | {"teams": [["Ada", "Ben"], ["Cai", "Dan"]]},
        good | {"level": "advanced"},
    ]
    for body in malformed:
        answer = scene.call("PUT", path, host, body)
        assert _error(answer) == (422, "VALIDATION_FAILED"), body
    seen = scene.teams(activity, host)
    assert (seen["version"], seen["teams"], len(seen["without_team"])) == (0, None, 4)
    assert scene.notices(activity) == []


def test_three_people_cannot_be_teams(scene: Scene) -> None:
    host = scene.person()
    activity = scene.activity(host)
    ada, ben, cai = scene.group(activity, "Ada", "Ben", "Cai")
    refused = scene.confirm(activity, host, [ada, ben], [cai])
    assert _error(refused) == (409, "TEAMS_TOO_FEW_PEOPLE")


def test_a_change_before_the_host_confirms_is_a_conflict(scene: Scene) -> None:
    host, eve = scene.person(), scene.person("Eve")
    activity = scene.activity(host)
    ada, ben, cai, dan = scene.group(activity, "Ada", "Ben", "Cai", "Dan")
    new = scene.join(activity, eve)
    refused = scene.confirm(activity, host, [ada, ben], [cai, dan])
    assert _error(refused) == (409, "TEAMS_OUT_OF_DATE")
    scene.leave(ada)
    refused = scene.confirm(activity, host, [ada, ben], [cai, dan, new])
    assert _error(refused) == (409, "TEAMS_OUT_OF_DATE")
    assert _ok(scene.confirm(activity, host, [new, ben], [cai, dan]))["version"] == 1


@pytest.mark.parametrize("based_on", ["first teams", "saved teams", "suggestion"])
def test_a_person_who_comes_back_with_another_level_makes_older_teams_out_of_date(
    scene: Scene, based_on: str
) -> None:
    """Neither the RSVP ids nor the version of the teams show it."""
    host = scene.person()
    activity = scene.activity(host)
    ada, ben, cai, dan = scene.group(activity, "Ada", "Ben", "Cai", "Dan")
    teams = [[ada, ben], [cai, dan]]
    if based_on == "saved teams":
        _ok(scene.confirm(activity, host, *teams))
    before = scene.teams(activity, host)
    version, token = before["version"], before["roster_token"]
    if based_on == "suggestion":
        answer = _ok(scene.suggest(activity, host))
        token = answer["roster_token"]
        teams = [[UUID(m["rsvp_id"]) for m in team["members"]] for team in answer["teams"]]
    scene.leave(ada)
    assert scene.join(activity, scene.user_of(ada), "advanced") == ada
    after = scene.teams(activity, host)
    assert after["version"] == version
    refused = scene.confirm(activity, host, *teams, version=version, token=token)
    assert _error(refused) == (409, "TEAMS_OUT_OF_DATE")
    assert scene.teams(activity, host) == after
    assert len(scene.notices(activity)) == version
    # After reading again, or with a new suggestion, the host can place them.
    for new in (after["roster_token"], _ok(scene.suggest(activity, host))["roster_token"]):
        placed = _ok(scene.confirm(activity, host, *teams, version=version, token=new))
        assert (placed["version"], placed["without_team"]) == (version + 1, [])


def test_inv29_the_roster_token_follows_who_has_a_seat_and_not_the_levels(scene: Scene) -> None:
    host, eve = scene.person(), scene.person("Eve")
    activity = scene.activity(host)
    ada, *_ = scene.group(activity, "Ada", "Ben", "Cai", "Dan")
    seen = [scene.token(activity)]
    # The same for the same people, also when one of them changes only the level.
    changed = scene.call("PUT", f"/rsvps/{ada}/level", scene.user_of(ada), {"level": "advanced"})
    assert _ok(changed)["level"] == "advanced"
    assert scene.token(activity) == _ok(scene.suggest(activity, host))["roster_token"] == seen[0]
    scene.book(activity, scene.person(), status="waitlisted")
    scene.book(activity, scene.person(), status="offered")
    assert scene.token(activity) == seen[0]
    # Another one after every change of the confirmed people.
    new = scene.join(activity, eve)
    seen.append(scene.token(activity))
    scene.leave(ada)
    seen.append(scene.token(activity))
    for level in ("beginner", "beginner"):
        scene.leave(new)
        seen.append(scene.token(activity))
        scene.join(activity, eve, level)
        seen.append(scene.token(activity))
    # Without Eve the people are the same both times, so that token comes back.
    assert seen[3] == seen[5]
    del seen[5]
    assert len(set(seen)) == len(seen) == 6
    # Only the host gets it.
    assert scene.teams(activity, eve)["roster_token"] is None


@pytest.mark.parametrize("change", ["leave", "join"])
def test_a_change_while_the_host_confirms_is_a_conflict(scene: Scene, change: str) -> None:
    """The request waits for the other transaction and then sees what it did."""
    host = scene.person()
    activity = scene.activity(host)
    ada, ben, cai, dan = scene.group(activity, "Ada", "Ben", "Cai", "Dan")
    extra = scene.book(activity, scene.person("Eve"), status="waitlisted")
    token = scene.token(activity)
    with ThreadPoolExecutor(1) as pool, Session(get_engine()) as session:
        with session.begin():
            activities.lock_for_rsvp(session, activity)
            session.execute(
                text("UPDATE rsvps SET status = :status, confirmed_at = now() WHERE id = :id"),
                {"status": "cancelled", "id": ada}
                if change == "leave"
                else {"status": "confirmed", "id": extra},
            )
            teams = ([ada, ben], [cai, dan])
            answer = pool.submit(scene.confirm, activity, host, *teams, token=token)
            _waiting(1)
        assert _error(answer.result(timeout=20)) == (409, "TEAMS_OUT_OF_DATE")
    assert scene.teams(activity, host)["teams"] is None


def test_a_person_who_leaves_waits_until_the_teams_are_saved(
    scene: Scene, monkeypatch: pytest.MonkeyPatch
) -> None:
    host = scene.person()
    activity = scene.activity(host)
    ada, ben, cai, dan = scene.group(activity, "Ada", "Ben", "Cai", "Dan")
    store = grouping_repository.store
    with ThreadPoolExecutor(1) as pool:
        leaving = []

        def then_somebody_leaves(*args: Any) -> int:
            version = store(*args)
            leaving.append(pool.submit(scene.leave, ada))
            _waiting(1)
            return version

        monkeypatch.setattr(grouping_repository, "store", then_somebody_leaves)
        assert _by_team(_ok(scene.confirm(activity, host, [ada, ben], [cai, dan]))) == [
            ["Ada", "Ben"],
            ["Cai", "Dan"],
        ]
        leaving[0].result(timeout=20)
    assert _by_team(scene.teams(activity, host)) == [["Ben"], ["Cai", "Dan"]]


def test_two_devices_that_confirm_at_once_do_not_overwrite_each_other(scene: Scene) -> None:
    host = scene.person()
    activity = scene.activity(host)
    ada, ben, cai, dan = scene.group(activity, "Ada", "Ben", "Cai", "Dan")
    token = scene.token(activity)
    with ThreadPoolExecutor(2) as pool, Session(get_engine()) as session:
        with session.begin():
            activities.lock_for_rsvp(session, activity)
            answers = [
                pool.submit(scene.confirm, activity, host, [ada, ben], [cai, dan], token=token),
                pool.submit(scene.confirm, activity, host, [ada, cai], [ben, dan], token=token),
            ]
            _waiting(2)
        found = [answer.result(timeout=20) for answer in answers]
    assert sorted(answer.status_code for answer in found) == [200, 409]
    [refused] = [answer for answer in found if answer.status_code == 409]
    assert _error(refused) == (409, "TEAMS_OUT_OF_DATE")
    [saved] = [answer for answer in found if answer.status_code == 200]
    assert scene.teams(activity, host) == saved.json()
    assert scene.notices(activity) == ["chat.teams_confirmed:1"]


def test_a_host_whose_account_is_deleted_meanwhile_confirms_nothing(scene: Scene) -> None:
    host = scene.person()
    activity = scene.activity(host)
    ada, ben, cai, dan = scene.group(activity, "Ada", "Ben", "Cai", "Dan")
    token = scene.token(activity)
    with ThreadPoolExecutor(1) as pool, Session(get_engine()) as session:
        with session.begin():
            assert users.lock_account(session, host)
            users.erase_account(session, host, datetime.now(UTC))
            teams = ([ada, ben], [cai, dan])
            answer = pool.submit(scene.confirm, activity, host, *teams, token=token)
            _waiting(1)
        assert _error(answer.result(timeout=20)) == (401, "AUTH_REQUIRED")
    assert scene.sql("SELECT 1 FROM team_formations WHERE activity_id = :id", id=activity) == []


# --- Afterwards ------------------------------------------------------------------------------


def test_who_leaves_is_no_longer_shown_and_who_arrives_has_no_team(scene: Scene) -> None:
    host, eve = scene.person("Host"), scene.person("Eve")
    activity = scene.activity(host)
    ada, ben, cai, dan = scene.group(activity, "Ada", "Ben", "Cai", "Dan")
    _ok(scene.confirm(activity, host, [ada, ben], [cai, dan]))
    queued = scene.value("SELECT count(*) FROM outbox_events WHERE event_type LIKE 'notif%'")
    scene.leave(ada)
    new = scene.join(activity, eve)
    seen = scene.teams(activity, host)
    assert _by_team(seen) == [["Ben"], ["Cai", "Dan"]]
    assert (seen["version"], _names(seen["without_team"])) == (1, ["Eve"])
    assert _by_team(scene.teams(activity, eve)) == [["Ben"], ["Cai", "Dan"]]
    # The host is not told: the page shows it.
    hosted = "SELECT count(*) FROM notifications WHERE user_id = :id"
    assert scene.value(hosted, id=host) == 0
    after = scene.value(
        "SELECT count(*) FROM outbox_events WHERE event_type LIKE 'notif%'"
        " AND payload->>'user_id' = :id",
        id=str(host),
    )
    assert (after, queued) == (0, queued)

    # Coming back is arriving: Ada is not put back in her old team.
    assert scene.join(activity, scene.user_of(ada)) == ada
    seen = scene.teams(activity, host)
    assert _by_team(seen) == [["Ben"], ["Cai", "Dan"]]
    assert _names(seen["without_team"]) == ["Ada", "Eve"]
    placed = _ok(scene.confirm(activity, host, [ada, ben, new], [cai, dan], version=1))
    assert (placed["version"], placed["without_team"]) == (2, [])
    assert _by_team(placed) == [["Ada", "Ben", "Eve"], ["Cai", "Dan"]]


def test_a_team_that_everybody_left_stays_until_the_host_confirms_again(scene: Scene) -> None:
    host = scene.person()
    activity = scene.activity(host)
    ada, ben, cai, dan, eve, fay = scene.group(activity, "Ada", "Ben", "Cai", "Dan", "Eve", "Fay")
    _ok(scene.confirm(activity, host, [ada, ben], [cai, dan], [eve, fay]))
    for rsvp_id in (eve, fay):
        scene.leave(rsvp_id)
    assert _by_team(scene.teams(activity, host)) == [["Ada", "Ben"], ["Cai", "Dan"], []]
    again = _ok(scene.confirm(activity, host, [ada, ben], [cai, dan], version=1))
    assert (again["version"], _by_team(again)) == (2, [["Ada", "Ben"], ["Cai", "Dan"]])


def test_a_deleted_person_leaves_coming_teams_and_stays_in_past_ones_without_a_name(
    scene: Scene,
) -> None:
    host = scene.person("Host")
    ada, ben, cai, dan = (scene.person(name) for name in ("Ada", "Ben", "Cai", "Dan"))
    past, coming = scene.activity(host), scene.activity(host, starts=3 * DAY)
    for activity in (past, coming):
        seats = [scene.book(activity, person) for person in (ada, ben, cai, dan)]
        _ok(scene.confirm(activity, host, seats[:2], seats[2:]))
    scene.sql(
        "UPDATE activities SET status = 'completed', time_range = tstzrange(now()"
        " - interval '3 hours', now() - interval '1 hour') WHERE id = :id",
        id=past,
    )
    with Session(get_engine()) as session, session.begin():
        assert users.lock_account(session, ada)
        users.erase_account(session, ada, datetime.now(UTC))
    account.clean_up(ada, "teams-fixture")
    seen = scene.teams(past, ben)
    assert _by_team(seen) == [["Ben", "Deleted user"], ["Cai", "Dan"]]
    assert [m["is_deleted"] for m in seen["teams"][0]["members"]] == [False, True]
    assert _by_team(scene.teams(coming, ben)) == [["Ben"], ["Cai", "Dan"]]
    assert scene.teams(coming, host)["without_team"] == []


# --- The result ------------------------------------------------------------------------------


def _running(scene: Scene, *teams: Sequence[str]) -> tuple[UUID, UUID, list[list[UUID]]]:
    """An activity that started an hour ago with confirmed teams of these new people."""
    host = scene.person("Host")
    activity = scene.activity(host, starts=-HOUR)
    seats = [scene.group(activity, *names) for names in teams]
    _ok(scene.confirm(activity, host, *seats))
    return host, activity, seats


def test_the_host_enters_changes_and_clears_the_result(scene: Scene) -> None:
    host, activity, seats = _running(scene, ("Ada", "Ben"), ("Cai", "Dan"), ("Eve", "Fay"))
    member = scene.user_of(seats[0][0])
    before = scene.teams(activity, host)
    assert (before["places"], before["can_edit"], before["can_set_result"]) == (None, True, True)
    told = "SELECT count(*) FROM outbox_events"
    queued = scene.value(told)

    # Only the order counts: after a shared place the next one is skipped.
    for sent, saved in (
        ([2, 1, 1], [3, 1, 1]),
        ([3, 1, 1], [3, 1, 1]),
        ([5, 9, 2], [2, 3, 1]),
        ([4, 4, 4], [1, 1, 1]),
        ([1, 3, 1], [1, 3, 1]),
    ):
        answer = _ok(scene.result(activity, host, sent))
        assert answer == before | {"places": saved, "can_edit": False}
        assert scene.teams(activity, host) == answer
    seen = scene.teams(activity, member)
    assert (seen["places"], seen["can_edit"], seen["can_set_result"]) == ([1, 3, 1], False, False)

    # The places are for these teams, so the teams stay while there are places.
    assert _error(scene.suggest(activity, host)) == (409, "TEAMS_LOCKED")
    turned = [seats[1], seats[0], seats[2]]
    refused = scene.confirm(activity, host, *turned, version=1)
    assert _error(refused) == (409, "TEAMS_LOCKED")
    for _ in range(2):
        assert _ok(scene.result(activity, host, None)) == before
    assert scene.teams(activity, member)["places"] is None
    assert _ok(scene.confirm(activity, host, *turned, version=1))["version"] == 2
    # Nobody is told about a result; the one new event is the notice for the new teams.
    assert scene.value(told) == queued + 1
    assert scene.notices(activity) == ["chat.teams_confirmed:1", "chat.teams_confirmed:2"]


def test_a_result_is_open_from_the_start_until_attendance_closes(scene: Scene) -> None:
    host = scene.person("Host")
    minute = timedelta(minutes=1)

    def teams(starts: timedelta, **options: Any) -> UUID:
        activity = scene.activity(host, starts=starts, **options)
        names = ("Ada", "Ben", "Cai", "Dan")
        people = [scene.user_of(rsvp_id) for rsvp_id in scene.group(activity, *names)]
        scene.played(activity, people[:2], people[2:])
        return activity

    for starts in (-minute, -3 * HOUR, minute - 26 * HOUR):
        activity = teams(starts)
        assert scene.teams(activity, host)["can_set_result"] is True
        assert _ok(scene.result(activity, host, [1, 2]))["places"] == [1, 2]

    unconfirmed = scene.activity(host, starts=-HOUR)
    scene.group(unconfirmed, "Ada", "Ben", "Cai", "Dan")
    for activity in (
        teams(minute),
        teams(-minute - 26 * HOUR),
        teams(-3 * HOUR, status="completed"),
        teams(-HOUR, teams=False),
        unconfirmed,
    ):
        assert scene.teams(activity, host)["can_set_result"] is False
        for places in ([1, 2], None):
            refused = scene.result(activity, host, places)
            assert _error(refused) == (409, "TEAMS_RESULT_CLOSED")
    cancelled = teams(-HOUR, status="cancelled")
    assert _error(scene.result(cancelled, host, [1, 2])) == (409, "ACTIVITY_CANCELLED")


def test_only_the_host_enters_a_result(scene: Scene) -> None:
    _, activity, seats = _running(scene, ("Ada", "Ben"), ("Cai", "Dan"))
    for other in (scene.user_of(seats[0][0]), scene.person()):
        assert _error(scene.result(activity, other, [1, 2])) == (403, "PERMISSION_DENIED")
    hidden = scene.activity(scene.person(), starts=-HOUR, visibility="invite_only")
    assert _error(scene.result(hidden, scene.person(), [1, 2])) == (404, "ACTIVITY_NOT_FOUND")
    assert scene.sql("SELECT 1 FROM team_formations WHERE places IS NOT NULL") == []


@pytest.mark.parametrize(
    "change",
    [
        {"places": [1]},
        {"places": [1, 2, 3]},
        {"places": [0, 1]},
        {"places": [1, 51]},
        {"places": [1, "2"]},
        {"places": [1.5, 2]},
        {"places": [1, None]},
        {"places": []},
        {"version": 0},
        {"version": None},
        {"winner": 1},
        {"places": ...},
    ],
)
def test_a_result_needs_one_place_for_each_team(scene: Scene, change: dict[str, object]) -> None:
    host, activity, _ = _running(scene, ("Ada", "Ben"), ("Cai", "Dan"))
    body = {"version": 1, "places": [1, 2]} | change
    body = {name: value for name, value in body.items() if value is not ...}
    answer = scene.call("PUT", f"/activities/{activity}/teams/result", host, body)
    assert _error(answer) == (422, "VALIDATION_FAILED")
    assert scene.teams(activity, host)["places"] is None


def test_a_result_for_other_teams_is_a_conflict(scene: Scene) -> None:
    """Two devices at once: the places never end up at teams they were not meant for."""
    host, activity, seats = _running(scene, ("Ada", "Ben"), ("Cai", "Dan"))
    assert _error(scene.result(activity, host, [1, 2], version=2)) == (409, "TEAMS_OUT_OF_DATE")
    token = scene.token(activity)
    turned = (seats[1], seats[0])
    with ThreadPoolExecutor(2) as pool, Session(get_engine()) as session:
        with session.begin():
            activities.lock_for_rsvp(session, activity)
            confirmed = pool.submit(scene.confirm, activity, host, *turned, version=1, token=token)
            entered = pool.submit(scene.result, activity, host, [1, 2])
            _waiting(2)
        found = (confirmed.result(timeout=20), entered.result(timeout=20))
    saved = scene.teams(activity, host)
    if found[0].status_code == 200:
        assert _error(found[1]) == (409, "TEAMS_OUT_OF_DATE")
        assert (saved["version"], saved["places"]) == (2, None)
    else:
        assert _error(found[0]) == (409, "TEAMS_LOCKED")
        assert (saved["version"], saved["places"]) == (1, [1, 2])


def test_a_result_that_waits_for_the_end_of_attendance_is_refused(scene: Scene) -> None:
    host, activity, _ = _running(scene, ("Ada", "Ben"), ("Cai", "Dan"))
    with ThreadPoolExecutor(1) as pool, Session(get_engine()) as session:
        with session.begin():
            activities.lock_for_rsvp(session, activity)
            activities.complete_attendance(session, activity, datetime.now(UTC), "teams-fixture")
            answer = pool.submit(scene.result, activity, host, [1, 2])
            _waiting(1)
        assert _error(answer.result(timeout=20)) == (409, "TEAMS_RESULT_CLOSED")


def test_a_host_whose_account_is_deleted_meanwhile_enters_nothing(scene: Scene) -> None:
    host, activity, _ = _running(scene, ("Ada", "Ben"), ("Cai", "Dan"))
    with ThreadPoolExecutor(1) as pool, Session(get_engine()) as session:
        with session.begin():
            assert users.lock_account(session, host)
            users.erase_account(session, host, datetime.now(UTC))
            answer = pool.submit(scene.result, activity, host, [1, 2])
            _waiting(1)
        assert _error(answer.result(timeout=20)) == (401, "AUTH_REQUIRED")
    assert scene.sql("SELECT 1 FROM team_formations WHERE places IS NOT NULL") == []


def test_an_activity_that_is_moved_to_another_day_has_no_result(scene: Scene) -> None:
    host, activity, _ = _running(scene, ("Ada", "Ben"), ("Cai", "Dan"))
    entered = _ok(scene.result(activity, host, [1, 2]))
    _ok(scene.patch(activity, host, description="Bring water"))
    assert scene.teams(activity, host) == entered
    starts = datetime.now(UTC) + DAY
    times = {"starts_at": starts.isoformat(), "ends_at": (starts + HOUR).isoformat()}
    _ok(scene.patch(activity, host, **times))
    moved = scene.teams(activity, host)
    assert moved == entered | {"places": None, "can_edit": True, "can_set_result": False}


def test_a_cancelled_activity_shows_no_result_and_moves_no_rating(scene: Scene) -> None:
    host, activity, seats = _running(scene, ("Ada", "Ben"), ("Cai", "Dan"))
    _ok(scene.result(activity, host, [1, 2]))
    body = {"version": 1, "reason": "Rain", "no_activity_held": True}
    _ok(scene.call("POST", f"/activities/{activity}/cancel", host, body))
    assert scene.teams(activity, host) == OFF
    with Session(get_engine()) as session:
        grouping.apply_result(session, activity)
    assert not scene.rated(activity)
    assert scene.ratings(*(scene.user_of(seat) for team in seats for seat in team)) == {}


# --- The ratings -----------------------------------------------------------------------------


def _expected(
    teams: Sequence[Sequence[UUID]], places: Sequence[int], start: float = 25.0
) -> dict[UUID, Any]:
    """The ratings after one result of people who all started at this level, within a rounding."""
    after = rate([[Rating(start, 25 / 3)] * len(team) for team in teams], places)
    return {
        user_id: pytest.approx(rating)
        for team, ratings in zip(teams, after)
        for user_id, rating in zip(team, ratings)
    }


def test_a_result_moves_the_ratings_when_attendance_closes(scene: Scene) -> None:
    """From the request of the host to the rows."""
    host, activity, seats = _running(scene, ("Ada", "Ben"), ("Cai", "Dan"))
    teams = [[scene.user_of(seat) for seat in team] for team in seats]
    everyone = [user_id for team in teams for user_id in team]
    _ok(scene.result(activity, host, [2, 1]))
    for table in ("activities", "rsvps"):
        column = "id" if table == "activities" else "activity_id"
        scene.sql(
            f"UPDATE {table} SET time_range = tstzrange(lower(time_range) - interval '1 day',"
            f" upper(time_range) - interval '1 day' + interval '1 minute') WHERE {column} = :id",
            id=activity,
        )
    # Attendance is open for one more minute.
    scene.close(activity)
    with Session(get_engine()) as session:
        grouping.apply_result(session, activity)
    assert (scene.rated(activity), scene.ratings(*everyone)) == (False, {})
    scene.sql(
        "UPDATE activities SET time_range = tstzrange(lower(time_range), upper(time_range)"
        " - interval '2 hours') WHERE id = :id",
        id=activity,
    )
    scene.sql("DELETE FROM scheduled_tasks")
    assert scene.close(activity) == [("succeeded", None)]
    assert scene.rated(activity)
    assert scene.ratings(*everyone) == _expected(teams, [2, 1])
    # The result stays for the members, and nobody can change it.
    seen = scene.teams(activity, everyone[0])
    assert (seen["places"], seen["can_set_result"]) == ([2, 1], False)
    assert _error(scene.result(activity, host, [1, 2])) == (409, "TEAMS_RESULT_CLOSED")


def _four(scene: Scene) -> tuple[list[UUID], list[list[UUID]]]:
    people = [scene.person(name) for name in ("Ada", "Ben", "Cai", "Dan")]
    return people, [people[:2], people[2:]]


def test_inv09_a_result_applied_again_changes_nothing(scene: Scene) -> None:
    people, teams = _four(scene)
    activity = scene.match(*teams, places=[1, 2])
    rows = "SELECT * FROM skill_ratings ORDER BY user_id"
    assert scene.close(activity) == [("succeeded", None)]
    first = scene.sql(rows)
    assert scene.ratings(*people) == _expected(teams, [1, 2])
    assert scene.close(activity) == [("succeeded", None)]
    with Session(get_engine()) as session:
        for _ in range(2):
            grouping.apply_result(session, activity)
    assert scene.sql(rows) == first


def _apply(activity: UUID) -> None:
    with Session(get_engine()) as session:
        grouping.apply_result(session, activity)


def test_inv09_a_result_applied_twice_at_the_same_time_counts_once(scene: Scene) -> None:
    people, teams = _four(scene)
    activity = scene.match(*teams, places=[1, 2], status="completed")
    with ThreadPoolExecutor(2) as pool, Session(get_engine()) as session:
        with session.begin():
            assert grouping_repository.formation(session, activity, lock=True)
            both = [pool.submit(_apply, activity) for _ in range(2)]
            _waiting(2)
        for one in both:
            one.result(timeout=20)
    assert scene.ratings(*people) == _expected(teams, [1, 2])


def test_inv09_a_job_that_stops_in_between_is_finished_by_the_next_attempt(
    scene: Scene, monkeypatch: pytest.MonkeyPatch
) -> None:
    people, teams = _four(scene)
    activity = scene.match(*teams, places=[1, 2])

    def stops(*_: object) -> None:
        raise ConnectionError

    # Between closing the attendance and the ratings, and then in the middle of the ratings.
    for place in ("_who_played", "rate"):
        with monkeypatch.context() as patch:
            patch.setattr(grouping, place, stops)
            assert scene.close(activity) == [("retry_pending", "ConnectionError")]
        status = scene.value("SELECT status FROM activities WHERE id = :id", id=activity)
        assert (status, scene.rated(activity), scene.ratings(*people)) == ("completed", False, {})
    assert scene.close(activity) == [("succeeded", None)]
    assert scene.ratings(*people) == _expected(teams, [1, 2])


@pytest.mark.parametrize("known", [False, True])
def test_two_results_for_the_same_people_at_once_both_count(
    scene: Scene, monkeypatch: pytest.MonkeyPatch, known: bool
) -> None:
    people, teams = _four(scene)
    if known:
        _apply(scene.match(*teams, places=[1, 1], status="completed", starts=-9 * DAY))
    now = scene.ratings(*people)
    start = [[now.get(user_id, Rating(25.0, 25 / 3)) for user_id in team] for team in teams]
    expected = rate(rate(start, [1, 2]), [1, 2])
    first, second = (
        scene.match(*teams, places=[1, 2], status="completed", starts=-days * DAY)
        for days in (2, 3)
    )
    with ThreadPoolExecutor(1) as pool:
        other: list[Future[None]] = []

        def while_the_other_waits(*args: Any) -> list[list[Rating]]:
            if not other:
                other.append(pool.submit(_apply, second))
                _waiting(1)
            return rate(*args)

        monkeypatch.setattr(grouping, "rate", while_the_other_waits)
        _apply(first)
        other[0].result(timeout=20)
    assert scene.ratings(*people) == {
        user_id: pytest.approx(rating)
        for team, ratings in zip(teams, expected)
        for user_id, rating in zip(team, ratings)
    }


def test_inv11_absent_people_are_left_out_and_unknown_ones_count(scene: Scene) -> None:
    ada, ben, cai, dan, eve, fay = (scene.person() for _ in range(6))
    activity = scene.match([ada, ben], [cai, dan], [eve, fay], places=[1, 2, 3])
    # The worker gives `unknown` to Cai and Dan. Nobody of the third team came.
    for person, label in {ada: "attended", ben: "no_show", eve: "excused", fay: "no_show"}.items():
        scene.label(activity, person, label)
    scene.close(activity)
    labels = scene.sql(
        "SELECT r.user_id, l.label FROM attendance_labels l JOIN rsvps r ON r.id = l.rsvp_id"
        " WHERE r.activity_id = :id",
        id=activity,
    )
    assert {row.label for row in labels if row.user_id in (cai, dan)} == {"unknown"}
    found = scene.ratings(ada, ben, cai, dan, eve, fay)
    assert found == _expected([[ada], [cai, dan]], [1, 2])


def test_a_result_with_one_team_left_moves_nothing(scene: Scene) -> None:
    people, teams = _four(scene)
    activity = scene.match(*teams, places=[1, 2])
    for person in teams[1]:
        scene.label(activity, person, "no_show")
    assert scene.close(activity) == [("succeeded", None)]
    assert scene.rated(activity)
    assert scene.ratings(*people) == {}


def test_a_result_counts_for_the_people_still_in_their_team(scene: Scene) -> None:
    people, teams = _four(scene)
    activity = scene.match(*teams, places=[1, 2])
    late = scene.person()
    scene.book(activity, late)
    ada, ben, cai, dan = people
    # Ben left, and Dan left and came back after the teams were confirmed.
    seat = " WHERE activity_id = :activity AND user_id = :user"
    scene.sql("UPDATE rsvps SET status = 'cancelled'" + seat, activity=activity, user=ben)
    scene.sql("UPDATE rsvps SET confirmed_at = now()" + seat, activity=activity, user=dan)
    scene.close(activity)
    assert scene.ratings(*people, late) == _expected([[ada], [cai]], [1, 2])


def test_there_is_one_rating_for_each_category_and_level(scene: Scene) -> None:
    people, teams = _four(scene)
    ada = people[0]
    matches = [
        scene.match(*teams, places=[1, 2], level=level, category=category, starts=-days * DAY)
        for days, (level, category) in enumerate(
            (
                ("beginner", "sports"),
                ("advanced", "sports"),
                ("beginner", "tabletop-games"),
                ("beginner", "sports"),
            ),
            start=2,
        )
    ]
    # A host gives no level: they count as the activity's, or as Intermediate.
    hosts = [scene.person("Host") for _ in range(2)]
    for host, level in zip(hosts, ("advanced", "all_levels")):
        activity = scene.match(*teams, places=[1, 2], level="beginner", starts=-9 * DAY)
        scene.sql(
            "UPDATE activities SET organiser_id = :host, level = :level WHERE id = :id",
            host=host,
            level=level,
            id=activity,
        )
        scene.sql("DELETE FROM rsvps WHERE activity_id = :id", id=activity)
        for user_id in (host, *people[1:]):
            scene.book(activity, user_id, None)
        scene.sql(
            "UPDATE team_members SET user_id = :host WHERE activity_id = :id AND user_id = :ada",
            host=host,
            id=activity,
            ada=ada,
        )
        scene.close(activity)
        scene.sql("DELETE FROM rsvps WHERE activity_id = :id", id=activity)
        scene.sql("DELETE FROM skill_ratings WHERE user_id = ANY(:ids)", ids=people)
    scene.close(*matches)
    read = (
        "SELECT c.code, s.level, s.mu FROM skill_ratings s JOIN categories c"
        " ON c.id = s.category_id WHERE s.user_id = :id"
    )
    found = {(row.code, row.level): row.mu for row in scene.sql(read, id=ada)}
    once = {
        level: rate([[Rating(mu, 25 / 3)] * 2] * 2, [1, 2])[0][0].mu for level, mu in START.items()
    }
    assert found[("tabletop-games", "beginner")] == pytest.approx(once["beginner"])
    assert found[("sports", "advanced")] == pytest.approx(once["advanced"])
    assert found[("sports", "beginner")] > once["beginner"]
    assert len(found) == 3
    assert [[(row.code, row.level) for row in scene.sql(read, id=host)] for host in hosts] == [
        [("sports", "advanced")],
        [("sports", "intermediate")],
    ]


def test_a_suggestion_uses_the_rating_of_the_category_and_level(
    scene: Scene, problems: list[Problem]
) -> None:
    people, teams = _four(scene)
    scene.close(scene.match(*teams, places=[1, 2]))
    rated = sorted(round(1000 * rating.mu) for rating in scene.ratings(*people).values())
    assert rated[0] == rated[1] < 25_000 < rated[2] == rated[3]
    host = scene.person()

    def asked(category: str = "sports", level: str = "intermediate") -> list[int]:
        activity = scene.activity(host, category=category)
        for person in people:
            scene.book(activity, person, level)
        _ok(scene.suggest(activity, host))
        scene.sql("DELETE FROM rsvps WHERE activity_id = :id", id=activity)
        return sorted(problems[-1].ratings)

    assert asked() == rated
    assert asked(level="beginner") == [20_000] * 4
    assert asked(category="tabletop-games") == [25_000] * 4


def test_strong_people_are_spread_by_their_results(scene: Scene) -> None:
    """All four chose the same level. Two of them won together, and each team gets one of them."""
    people, teams = _four(scene)
    scene.close(scene.match(*teams, places=[1, 2]))
    # Then the search does not know who was in a team with whom, so only the ratings can do it.
    scene.sql(
        "UPDATE activities SET teams_enabled = false WHERE id = ANY(:ids)", ids=scene.activities
    )
    host = scene.person()
    activity = scene.activity(host)
    seats = {str(scene.book(activity, person)): person for person in people}
    for _ in range(5):
        for team in _ok(scene.suggest(activity, host))["teams"]:
            won = [seats[member["rsvp_id"]] in teams[0] for member in team["members"]]
            assert sorted(won) == [False, True]


# --- Deleting an account while a result is applied (L1) ----------------------------------------


def _delete(user_id: UUID) -> None:
    with Session(get_engine()) as session, session.begin():
        assert users.lock_account(session, user_id)
        users.erase_account(session, user_id, datetime.now(UTC))


@pytest.mark.parametrize("known", [False, True])
def test_a_result_that_waits_for_a_deletion_writes_no_rating_for_it(
    scene: Scene, known: bool
) -> None:
    people, teams = _four(scene)
    ada = people[0]
    if known:
        _apply(scene.match(*teams, places=[1, 1], status="completed", starts=-9 * DAY))
    before = scene.ratings(*people)
    activity = scene.match(*teams, places=[1, 2])
    with ThreadPoolExecutor(1) as pool, Session(get_engine()) as session:
        with session.begin():
            assert users.lock_account(session, ada)
            users.erase_account(session, ada, datetime.now(UTC))
            applied = pool.submit(scene.close, activity)
            _waiting(1)
        assert applied.result(timeout=20) == [("succeeded", None)]
    found = scene.ratings(*people)
    assert found.get(ada) == before.get(ada)
    assert found.keys() - {ada} == set(people[1:])
    # The others move as if the deleted person had the start of their level.
    start = [[before.get(user_id, Rating(25.0, 25 / 3)) for user_id in team] for team in teams]
    start[0][0] = Rating(25.0, 25 / 3)
    [[_, ben], [cai, dan]] = rate(start, [1, 2])
    assert [found[user_id] for user_id in people[1:]] == [pytest.approx(r) for r in (ben, cai, dan)]
    account.clean_up(ada, "teams-fixture")
    _apply(activity)
    assert set(scene.ratings(*people)) == set(people[1:])


def test_a_deletion_waits_for_the_result_and_then_removes_the_rating(
    scene: Scene, monkeypatch: pytest.MonkeyPatch
) -> None:
    people, teams = _four(scene)
    ada = people[0]
    activity = scene.match(*teams, places=[1, 2])
    with ThreadPoolExecutor(1) as pool:
        deleting = []

        def while_the_deletion_waits(*args: Any) -> list[list[Rating]]:
            deleting.append(pool.submit(_delete, ada))
            _waiting(1)
            return rate(*args)

        monkeypatch.setattr(grouping, "rate", while_the_deletion_waits)
        assert scene.close(activity) == [("succeeded", None)]
        deleting[0].result(timeout=20)
    assert set(scene.ratings(*people)) == set(people)
    account.clean_up(ada, "teams-fixture")
    _apply(activity)
    assert scene.ratings(*people) == {
        user_id: rating for user_id, rating in _expected(teams, [1, 2]).items() if user_id != ada
    }
    seen = scene.teams(activity, people[1])
    assert _by_team(seen) == [["Ben", "Deleted user"], ["Cai", "Dan"]]
    assert seen["places"] == [1, 2]


def test_a_deactivated_account_keeps_its_rating_and_gets_no_new_one(scene: Scene) -> None:
    people, teams = _four(scene)
    _apply(scene.match(*teams, places=[1, 1], status="completed", starts=-9 * DAY))
    before = scene.ratings(*people)
    ada = people[0]
    scene.sql("UPDATE users SET account_status = 'deactivated' WHERE id = :id", id=ada)
    scene.close(scene.match(*teams, places=[1, 2]))
    after = scene.ratings(*people)
    assert after[ada] == before[ada]
    assert all(after[user_id] != before[user_id] for user_id in people[1:])


# --- A rating never leaves the server (INV-31) -------------------------------------------------

# Two numbers that nothing else in the database has: in any precision, or in the thousandths of the
# search. Ids and times are left out of the text first, because their digits are random.
SECRET = Rating(37.162537, 6.437519)
LEAK = re.compile(r"37[.,][12]|6[.,]4|3716[23]|64375")
NOISE = re.compile(r"[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{10,}|\d\d:\d\d:\d\d[.\d]*")
RATING_WORDS = re.compile(r"rating|skill|strength|balance|sigma|(^|_)mu($|_)", re.IGNORECASE)


def _leaks(*found: object) -> bool:
    return LEAK.search(NOISE.sub("", " ".join(map(str, found)))) is not None


def test_inv31_no_answer_has_a_rating(scene: Scene) -> None:
    """Every GET of the API as the host and as the person, and every answer about teams."""
    people, teams = _four(scene)
    scene.close(scene.match(*teams, places=[1, 2]))
    host = scene.person("Host")
    activity = scene.activity(host, starts=-HOUR)
    seats = [scene.book(activity, person) for person in people]
    scene.sql("UPDATE skill_ratings SET mu = :mu, sigma = :sigma", **SECRET._asdict())
    assert _leaks(scene.sql("SELECT mu FROM skill_ratings"))
    assert _leaks(scene.sql("SELECT round(sigma::numeric, 1)::text FROM skill_ratings"))

    answers = [
        scene.suggest(activity, host),
        scene.confirm(activity, host, seats[:2], seats[2:]),
        scene.result(activity, host, [2, 1]),
        scene.result(activity, host, [2, 1], version=7),
    ]
    assert [answer.status_code for answer in answers] == [200, 200, 200, 409]
    refused: dict[str, set[str]] = {"host": set(), "member": set()}
    paths = app.openapi()["paths"]
    for role, viewer in (("host", host), ("member", people[0])):
        name = scene.value("SELECT username FROM users WHERE id = :id", id=viewer)
        values = {
            "activity_id": activity,
            "slug": activity.hex[:10],
            "username": name,
            "kind": "avatar",
            "file_id": uuid4(),
        }
        for path in (path for path, methods in paths.items() if "get" in methods):
            token = issue_access_token(viewer, scene.secret, datetime.now(UTC))
            answer = scene.client.get(
                path.format(**values), headers={"Authorization": f"Bearer {token}"}
            )
            answers.append(answer)
            if answer.status_code != 200:
                refused[role].add(path.removeprefix(API))
    # So the rest was really answered. A new GET that needs more than these values shows up here.
    assert refused["host"] == {"/auth/csrf", "/media/{kind}/{file_id}.webp"}
    hosts_only = {
        f"/activities/{{activity_id}}/{part}" for part in ("attendance", "invites", "risk", "rsvps")
    }
    assert refused["member"] == refused["host"] | hosts_only
    for answer in answers:
        assert not _leaks(answer.text, answer.headers), answer.request.url


def test_inv31_no_field_of_the_api_is_named_like_a_rating() -> None:
    names: set[str] = set()

    def collect(node: object) -> None:
        if isinstance(node, dict):
            properties = node.get("properties")
            if isinstance(properties, dict):
                names.update(properties)
            names.update(str(p["name"]) for p in node.get("parameters", []) if "name" in p)
            for child in node.values():
                collect(child)
        elif isinstance(node, list):
            for child in node:
                collect(child)

    collect(app.openapi())
    assert {"roster_token", "places", "level", "activity_id"} <= names
    assert [name for name in names if RATING_WORDS.search(name)] == []


def test_inv31_events_notifications_and_logs_have_no_rating(
    scene: Scene, monkeypatch: pytest.MonkeyPatch, capfd: pytest.CaptureFixture[str]
) -> None:
    """The worker closes the attendance, moves the ratings and sends everything it queued. After
    that only `skill_ratings` has the numbers, in the whole database."""
    people, teams = _four(scene)
    published: list[object] = []
    monkeypatch.setattr(worker, "publish_activity_event", published.append)

    def secret(teams: Sequence[Sequence[Rating]], _places: object) -> list[list[Rating]]:
        return [[SECRET for _ in team] for team in teams]

    monkeypatch.setattr(grouping, "rate", secret)
    with capture_logs() as logs:
        assert scene.close(scene.match(*teams, places=[1, 2])) == [("succeeded", None)]
        while worker.drain_outbox() + worker.drain_notifications() + worker.drain_push():
            pass
    assert scene.ratings(*people) == dict.fromkeys(people, SECRET)
    assert published
    assert not _leaks(published, logs, capfd.readouterr())
    tables = scene.sql(
        "SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname = 'public'"
    )
    having = {
        table.name
        for table in tables
        if table.name != "spatial_ref_sys"
        for row in scene.sql(f"SELECT t::text AS all FROM {table.name} t")
        if _leaks(row[0])
    }
    assert having == {"skill_ratings"}


def test_inv31_a_failure_while_saving_ratings_logs_no_number(
    scene: Scene, monkeypatch: pytest.MonkeyPatch, capfd: pytest.CaptureFixture[str]
) -> None:
    """The error of the database quotes the row; the worker keeps only its type."""
    people, teams = _four(scene)
    wrong = Rating(SECRET.mu, -SECRET.sigma)
    monkeypatch.setattr(grouping, "rate", lambda teams, _: [[wrong for _ in t] for t in teams])
    with capture_logs() as logs:
        jobs = scene.close(scene.match(*teams, places=[1, 2]))
    assert jobs == [("retry_pending", "IntegrityError")]
    assert [log["event"] for log in logs] == ["job_attempt_failed"]
    assert not _leaks(logs, capfd.readouterr())
    assert scene.ratings(*people) == {}


def test_inv31_only_the_grouping_module_reads_the_ratings() -> None:
    source = Path(__file__).parents[3] / "backend"
    using = {
        path.relative_to(source / "src" / "gatherx").as_posix()
        for folder in ("src", "scripts")
        for path in (source / folder).rglob("*.py")
        if re.search(r"skill_ratings|SkillRating", path.read_text(encoding="utf-8"))
    }
    assert using == {"modules/grouping/models.py", "modules/grouping/repository.py"}
