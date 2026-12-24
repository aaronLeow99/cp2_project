"""For You weighted + MMR ranking and logging (T-W8.01, system_design §6.5 and §11, ADR 0014)."""

import math
import os
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from threading import Barrier, Event
from typing import Any, Self
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import Connection, delete, event, select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.main import app
from gatherx.ml.recommend.ranker import Candidate, Ranked, UserContext, config_hash
from gatherx.ml.recommend.weighted import Signals, WeightedMmrRanker
from gatherx.modules.activities.models import Activity, Venue
from gatherx.modules.recommend import repository as recommend_repository
from gatherx.modules.recommend import scoring
from gatherx.modules.recommend import service as recommendations
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp.models import Rsvp
from gatherx.modules.users.models import User, UserCategoryPref, UserInterest

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated PostgreSQL database",
    ),
]
PATH = "/api/v1/recommendations"
OTHER_AREA = "my-sgr-petaling-jaya"


def _category(code: str) -> UUID:
    with Session(get_engine()) as session:
        found: UUID = session.execute(
            text("SELECT id FROM categories WHERE code = :code"), {"code": code}
        ).scalar_one()
        return found


@dataclass
class World:
    """A private area: no other test and no demo data puts activities in it."""

    client: TestClient
    key: str
    area_id: UUID
    host_id: UUID = field(default_factory=uuid4)
    users: list[UUID] = field(default_factory=list)
    venues: dict[UUID, UUID] = field(default_factory=dict)

    def headers(self, user_id: UUID) -> dict[str, str]:
        token = issue_access_token(user_id, self.key, datetime.now(UTC))
        return {"Authorization": f"Bearer {token}"}

    def user(
        self,
        *,
        area: bool = True,
        interests: tuple[str, ...] = ("tabletop-games",),
        pins: tuple[str, ...] = (),
        research: bool = True,
    ) -> UUID:
        user_id = uuid4()
        with Session(get_engine()) as session, session.begin():
            session.add(
                User(
                    id=user_id,
                    email=f"{user_id}@example.com",
                    password_hash="fixture",
                    display_name="For You test account",
                    home_area_id=self.area_id if area else None,
                )
            )
            session.flush()
            session.add_all(
                UserInterest(user_id=user_id, category_id=_category(code)) for code in interests
            )
            session.add_all(
                UserCategoryPref(user_id=user_id, category_id=_category(code), position=index)
                for index, code in enumerate(pins, start=1)
            )
        self.users.append(user_id)
        if research:
            _consent(self, user_id, "research")
        return user_id

    def activities(
        self,
        starts: list[datetime],
        *,
        category: str = "tabletop-games",
        area: UUID | None = None,
        status: str = "published",
        organiser: UUID | None = None,
    ) -> list[UUID]:
        area = area or self.area_id
        ids = []
        with Session(get_engine()) as session, session.begin():
            if area not in self.venues:
                venue = Venue(
                    id=uuid4(),
                    name=f"For You hall {uuid4()}",
                    address="Jalan Ujian 1",
                    area_id=area,
                    location="SRID=4326;POINT(101.70 3.15)",
                )
                session.add(venue)
                session.flush()
                self.venues[area] = venue.id
            for start in starts:
                activity_id = uuid4()
                session.add(
                    Activity(
                        id=activity_id,
                        organiser_id=organiser or self.host_id,
                        category_id=_category(category),
                        venue_id=self.venues[area],
                        title="Evening session",
                        description="",
                        time_range=Range(start, start + timedelta(hours=2)),
                        min_players=2,
                        max_players=8,
                        waitlist_capacity=2,
                        fee_minor_units=1500,
                        status=status,
                    )
                )
                ids.append(activity_id)
        return ids

    def get(self, user_id: UUID, *, browse: bool = False) -> dict[str, Any]:
        response = self.client.get(
            PATH, headers=self.headers(user_id), params={"browse": "true"} if browse else {}
        )
        assert response.status_code == 200, response.text
        body: dict[str, Any] = response.json()
        return body


def soon(hours: float) -> datetime:
    return datetime.now(UTC).replace(microsecond=0) + timedelta(hours=hours)


@pytest.fixture
def world() -> Iterator[World]:
    key = token_urlsafe(48)
    app.dependency_overrides[get_signing_key] = lambda: key
    area_id = uuid4()
    with Session(get_engine()) as session, session.begin():
        state = session.scalars(select(Region.id).where(Region.code == "my-kl")).one()
        session.add(
            Region(
                id=area_id,
                parent_id=state,
                level="area",
                code=f"test-for-you-{area_id.hex[:12]}",
                name="For You test area",
                centroid="SRID=4326;POINT(101.71 3.16)",
            )
        )
    with TestClient(app) as client:
        world = World(client, key, area_id)
        world.host_id = world.user(area=False, research=False)
        try:
            yield world
        finally:
            app.dependency_overrides.pop(get_signing_key)
            with Session(get_engine()) as session, session.begin():
                owned = select(Activity.id).where(Activity.organiser_id.in_(world.users))
                ids = list(session.scalars(owned))
                session.execute(
                    text(
                        "DELETE FROM rsvp_status_history WHERE rsvp_id IN "
                        "(SELECT id FROM rsvps WHERE activity_id = ANY(:ids))"
                    ),
                    {"ids": ids},
                )
                session.execute(delete(Rsvp).where(Rsvp.activity_id.in_(ids)))
                session.execute(delete(Activity).where(Activity.id.in_(ids)))
                session.execute(delete(User).where(User.id.in_(world.users)))
                session.execute(delete(Venue).where(Venue.id.in_(list(world.venues.values()))))
                session.execute(delete(Region).where(Region.id == area_id))


def _request(recommendation_id: str) -> dict[str, Any]:
    with Session(get_engine()) as session:
        row = (
            session.execute(
                text("SELECT * FROM recommendation_requests WHERE id = :id"),
                {"id": recommendation_id},
            )
            .mappings()
            .one()
        )
        return dict(row)


def _candidates(recommendation_id: str) -> list[dict[str, Any]]:
    with Session(get_engine()) as session:
        rows = session.execute(
            text(
                "SELECT activity_id, rank, score, features FROM recommendation_candidates "
                "WHERE recommendation_request_id = :id ORDER BY rank"
            ),
            {"id": recommendation_id},
        ).mappings()
        return [dict(row) for row in rows]


def _impressions(recommendation_id: str) -> list[dict[str, Any]]:
    with Session(get_engine()) as session:
        rows = session.execute(
            text(
                "SELECT * FROM recommendation_impressions "
                "WHERE recommendation_request_id = :id ORDER BY position"
            ),
            {"id": recommendation_id},
        ).mappings()
        return [dict(row) for row in rows]


def _ids(body: dict[str, Any]) -> list[UUID]:
    return [UUID(item["activity"]["id"]) for item in body["items"]]


def test_weighted_recommendations_respect_pins_and_the_home_area(world: World) -> None:
    viewer = world.user(interests=("tabletop-games", "sports"), pins=("tabletop-games",))
    later, first, second = world.activities([soon(72), soon(24), soon(48)])
    world.activities([soon(1)], category="sports")  # not pinned
    with Session(get_engine()) as session:
        other = session.scalars(select(Region.id).where(Region.code == OTHER_AREA)).one()
    world.activities([soon(2)], area=other)  # outside the home area
    world.activities([soon(-3)])  # started
    world.activities([soon(3)], status="draft")
    world.activities([soon(4)], status="cancelled")

    body = world.get(viewer)

    assert _ids(body) == [first, second, later]
    assert [item["position"] for item in body["items"]] == [1, 2, 3]
    request = _request(body["recommendation_id"])
    assert request["candidate_count"] == 3
    assert request["user_id"] == viewer
    assert request["ranker_version"] == "weighted-mmr-serving-v1"
    assert request["config_hash"] == config_hash(scoring.ranker(False, {}).config)
    assert request["feature_schema"] == "rq1-candidate-v4"
    assert request["experiment_assignment_id"] is None
    assert request["context"]["pins_source"] == "explicit"


def test_browse_recommendations_use_interests_and_a_separate_snapshot(world: World) -> None:
    viewer = world.user(interests=("sports",), pins=("tabletop-games",))
    headers = world.headers(viewer)
    (pinned,) = world.activities([soon(1)])
    (local,) = world.activities([soon(3)], category="sports")
    with Session(get_engine()) as session:
        other = session.scalars(select(Region.id).where(Region.code == OTHER_AREA)).one()
    (outside,) = world.activities([soon(2)], category="sports", area=other)

    def browse() -> dict[str, Any]:
        reply = world.client.get(PATH, headers=headers, params={"browse": "true"})
        assert reply.status_code == 200, reply.text
        body: dict[str, Any] = reply.json()
        return body

    legacy = world.get(viewer)
    assert _ids(legacy) == [pinned]
    nationwide = browse()
    assert outside in _ids(nationwide) and local in _ids(nationwide)
    assert _ids(nationwide).index(outside) < _ids(nationwide).index(local)
    assert pinned not in _ids(nationwide)
    assert nationwide["recommendation_id"] != legacy["recommendation_id"]
    assert browse()["recommendation_id"] == nationwide["recommendation_id"]

    updated = world.client.patch(
        "/api/v1/users/me/settings", headers=headers, json={"browse_region_id": str(world.area_id)}
    )
    assert updated.status_code == 200, updated.text
    selected = browse()
    assert _ids(selected) == [local]
    request = _request(selected["recommendation_id"])
    assert request["ranker_version"] == "weighted-mmr-browse-v1"
    assert request["feature_schema"] == "rq1-candidate-v5"
    assert request["config_hash"] == config_hash(scoring.ranker(True, {}).config)
    assert request["config_hash"] != _request(legacy["recommendation_id"])["config_hash"]
    assert request["context"] == {
        "browse_region_id": str(world.area_id),
        "interests": [{"category_id": str(_category("sports"))}],
        "excluded": {"hosted": 0, "joined": 0},
    }
    (candidate,) = _candidates(selected["recommendation_id"])
    assert candidate["features"]["category_interest"] is True
    assert "distance" not in candidate["features"]["signals"]
    assert "pinned_position" not in candidate["features"]
    assert "same_area" not in candidate["features"]
    assert world.get(viewer)["recommendation_id"] == legacy["recommendation_id"]


def test_mmr_promotes_variety_over_a_near_duplicate(world: World) -> None:
    viewer = world.user(interests=("tabletop-games", "sports"), pins=("tabletop-games",))
    first, duplicate = world.activities([soon(30), soon(31)])
    (different,) = world.activities([soon(32)], category="sports")

    body = world.get(viewer, browse=True)

    assert _ids(body) == [first, different, duplicate]


def test_equal_start_times_are_ordered_by_activity_id(world: World) -> None:
    viewer = world.user()
    start = soon(30)
    ids = world.activities([start] * 4)

    assert _ids(world.get(viewer)) == sorted(ids)


def test_default_pins_are_three_interests_pilot_categories_first(world: World) -> None:
    viewer = world.user(
        interests=("outdoor-adventure", "video-games", "fitness-wellness", "sports")
    )
    for code in ("outdoor-adventure", "video-games", "fitness-wellness", "sports"):
        world.activities([soon(10)], category=code)

    body = world.get(viewer)

    context = _request(body["recommendation_id"])["context"]
    expected = [str(_category(code)) for code in ("sports", "video-games", "outdoor-adventure")]
    assert context["pins"] == expected
    assert context["pins_source"] == "interests"
    assert {item["activity"]["category_id"] for item in body["items"]} == set(expected)


def test_explicit_pins_replace_the_default(world: World) -> None:
    viewer = world.user(interests=("sports", "tabletop-games"), pins=("outdoor-adventure",))
    world.activities([soon(5)], category="sports")
    (outdoor,) = world.activities([soon(6)], category="outdoor-adventure")

    body = world.get(viewer)

    assert _ids(body) == [outdoor]
    assert _request(body["recommendation_id"])["context"]["pins"] == [
        str(_category("outdoor-adventure"))
    ]


def test_serves_ten_and_stores_up_to_two_hundred_candidates(world: World) -> None:
    viewer = world.user()
    ids = world.activities([soon(10 + index) for index in range(205)])

    inserts: list[str] = []

    def count_inserts(
        conn: Any, cursor: Any, statement: str, params: Any, context: Any, executemany: bool
    ) -> None:
        if statement.startswith("INSERT INTO recommendation_"):
            inserts.append(statement.split()[2])

    engine = get_engine()
    event.listen(engine, "before_cursor_execute", count_inserts)
    try:
        body = world.get(viewer)
    finally:
        event.remove(engine, "before_cursor_execute", count_inserts)
    assert inserts.count("recommendation_candidates") == 1
    assert inserts.count("recommendation_impressions") == 1

    request = _request(body["recommendation_id"])
    assert request["candidate_count"] == 205
    candidates = _candidates(body["recommendation_id"])
    ranked_ids = [row["activity_id"] for row in candidates]
    assert set(ranked_ids) == set(ids[:200])
    assert _ids(body) == ranked_ids[:10]
    assert ranked_ids[:10] != ids[:10]
    assert [row["rank"] for row in candidates] == list(range(1, 201))
    impressions = _impressions(body["recommendation_id"])
    assert [row["id"] for row in impressions] == [
        UUID(item["impression_id"]) for item in body["items"]
    ]
    assert [(row["activity_id"], row["position"]) for row in impressions] == [
        (activity, position) for position, activity in enumerate(ranked_ids[:10], start=1)
    ]
    assert all(row["served_at"] == request["generated_at"] for row in impressions)
    assert all(
        (row["viewed_at"], row["clicked_at"], row["interleave_team"]) == (None, None, None)
        for row in impressions
    )


def test_candidates_store_point_in_time_features_and_scores(world: World) -> None:
    viewer = world.user(interests=("tabletop-games",), pins=("tabletop-games",))
    start = soon(26)
    (activity,) = world.activities([start])
    seated = world.user()
    with Session(get_engine()) as session, session.begin():
        session.add(
            Rsvp(
                id=uuid4(),
                activity_id=activity,
                user_id=seated,
                status="confirmed",
                time_range=Range(start, start + timedelta(hours=2)),
            )
        )

    body = world.get(viewer)

    request = _request(body["recommendation_id"])
    (row,) = _candidates(body["recommendation_id"])
    stored_signals = row["features"].pop("signals")
    assert stored_signals["interest"] == 1.0
    assert 0.0 < stored_signals["distance"] < 1.0
    assert stored_signals["urgency"] == pytest.approx(
        math.exp(-(start - request["generated_at"]).total_seconds() / (168 * 3_600))
    )
    assert "skill" not in stored_signals
    lead = int((start - request["generated_at"]).total_seconds())
    assert row["features"] == {
        "category_id": str(_category("tabletop-games")),
        "venue_id": str(world.venues[world.area_id]),
        "area_id": str(world.area_id),
        "starts_at": start.isoformat(),
        "ends_at": (start + timedelta(hours=2)).isoformat(),
        "lead_seconds": lead,
        "duration_seconds": 7200,
        "min_players": 2,
        "max_players": 8,
        "waitlist_capacity": 2,
        "occupied": 1,
        "waitlisted": 0,
        "fee_minor_units": 1500,
        "level": "all_levels",
        "pinned_position": 1,
        "last_level": None,
        "same_area": True,
    }
    (impression,) = _impressions(body["recommendation_id"])
    assert impression["final_score"] == row["score"]
    assert impression["final_score"] == pytest.approx(0.7 * impression["relevance_score"])


def _rsvp(activity: UUID, user: UUID, status: str, start: datetime) -> None:
    with Session(get_engine()) as session, session.begin():
        session.add(
            Rsvp(
                id=uuid4(),
                activity_id=activity,
                user_id=user,
                status=status,
                time_range=Range(start, start + timedelta(hours=2)),
                offer_expires_at=soon(1) if status == "offered" else None,
            )
        )


@pytest.mark.parametrize("browse", [False, True])
def test_ineligible_activities_are_not_candidates(world: World, browse: bool) -> None:
    viewer = world.user()
    starts = [soon(40 + 3 * index) for index in range(5)]
    (hosted,) = world.activities([soon(39)], organiser=viewer)
    confirmed, offered, waitlisted, cancelled, other = world.activities(starts)
    world.activities([soon(40.5)])  # overlaps the viewer's confirmed seat
    world.activities([soon(-3)])
    world.activities([soon(50)], status="cancelled")
    if browse:
        selected = world.client.patch(
            "/api/v1/users/me/settings",
            headers=world.headers(viewer),
            json={"browse_region_id": str(world.area_id)},
        )
        assert selected.status_code == 200, selected.text
    for activity, status, start in (
        (confirmed, "confirmed", starts[0]),
        (offered, "offered", starts[1]),
        (waitlisted, "waitlisted", starts[2]),
        (cancelled, "cancelled", starts[3]),
    ):
        _rsvp(activity, viewer, status, start)

    body = world.get(viewer, browse=browse)

    assert _ids(body) == [cancelled, other]
    request = _request(body["recommendation_id"])
    assert request["candidate_count"] == 2
    assert request["context"]["excluded"] == {"hosted": 1, "joined": 3}
    assert {row["activity_id"] for row in _candidates(body["recommendation_id"])} == {
        cancelled,
        other,
    }
    assert hosted not in _ids(body)


def test_a_full_activity_is_a_candidate_only_while_its_waitlist_has_room(world: World) -> None:
    viewer, guest = world.user(), world.user()
    full, waitlist = world.activities([soon(40), soon(50)])
    with Session(get_engine()) as session, session.begin():
        for activity, capacity in ((full, 0), (waitlist, 1)):
            row = session.get_one(Activity, activity)
            row.min_players, row.max_players, row.waitlist_capacity = 1, 1, capacity
    _rsvp(full, guest, "confirmed", soon(40))
    _rsvp(waitlist, guest, "confirmed", soon(50))

    assert _ids(world.get(viewer)) == [waitlist]


def test_bookings_shape_the_signals_and_the_level_is_stored_without_weight(world: World) -> None:
    viewer, friend = world.user(), world.user()
    booked, shared, plain = world.activities([soon(100), soon(30), soon(20)])
    _rsvp(booked, viewer, "confirmed", soon(100))
    _rsvp(booked, friend, "confirmed", soon(100))
    _rsvp(shared, friend, "confirmed", soon(30))
    with Session(get_engine()) as session, session.begin():
        session.execute(
            text(
                "UPDATE rsvps SET level = 'beginner', level_at = now() "
                "WHERE activity_id = :a AND user_id = :u"
            ),
            {"a": booked, "u": viewer},
        )

    body = world.get(viewer)

    # One known participant outweighs ten hours of urgency.
    assert _ids(body) == [shared, plain]
    rows = {row["activity_id"]: row["features"] for row in _candidates(body["recommendation_id"])}
    assert rows[shared]["signals"]["social"] == 0.25
    assert rows[plain]["signals"]["social"] == 0.0
    for features in rows.values():
        assert features["last_level"] == "beginner"
        assert "skill" not in features["signals"]


def test_a_recommendation_read_never_waits_for_a_locked_activity(world: World) -> None:
    viewer = world.user(research=False)
    (activity,) = world.activities([soon(10)])
    with Session(get_engine()) as session, session.begin():
        session.get_one(Activity, activity, with_for_update=True)  # as a join does
        with ThreadPoolExecutor(max_workers=1) as pool:
            assert _ids(pool.submit(world.get, viewer).result(timeout=10)) == [activity]


def test_cancellation_during_ranking_never_records_an_impression(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    viewer = world.user()
    cancelled, remaining = world.activities([soon(2), soon(4)])
    rank = WeightedMmrRanker.rank

    def cancel_before_serving(
        self: WeightedMmrRanker, context: UserContext, candidates: list[Candidate]
    ) -> list[Ranked]:
        result = rank(self, context, candidates)
        with Session(get_engine()) as session, session.begin():
            session.get_one(Activity, cancelled).status = "cancelled"
        return result

    monkeypatch.setattr(WeightedMmrRanker, "rank", cancel_before_serving)
    body = world.get(viewer)

    assert _ids(body) == [remaining]
    (impression,) = _impressions(body["recommendation_id"])
    assert impression["activity_id"] == remaining
    assert str(impression["id"]) == body["items"][0]["impression_id"]


def test_cards_keep_the_limited_view(world: World) -> None:
    viewer = world.user()
    (activity,) = world.activities([soon(40)])
    _rsvp(activity, world.user(), "confirmed", soon(40))

    (item,) = world.get(viewer)["items"]

    venue = item["activity"]["venue"]
    assert venue["location_precision"] == "area"
    assert venue["address"] is None
    assert venue["maps_url"] is None
    assert (venue["latitude"], venue["longitude"]) == (pytest.approx(3.16), pytest.approx(101.71))
    assert item["activity"]["confirmed_count"] == 1


def test_upcoming_rsvps_are_active_future_and_soonest_first(world: World) -> None:
    viewer = world.user()
    hours = {"past": -3, "cancelled": 5, "confirmed": 10, "offered": 20, "waitlisted": 30}
    ids = dict(zip(hours, world.activities([soon(h) for h in hours.values()]), strict=True))
    for key, status in (
        ("past", "confirmed"),
        ("cancelled", "cancelled"),
        ("confirmed", "confirmed"),
        ("offered", "offered"),
        ("waitlisted", "waitlisted"),
    ):
        _rsvp(ids[key], viewer, status, soon(hours[key]))
    path, headers = "/api/v1/users/me/rsvps", world.headers(viewer)

    first = world.client.get(path, headers=headers, params={"upcoming": "true", "limit": 2}).json()
    second = world.client.get(
        path, headers=headers, params={"upcoming": "true", "cursor": first["next_cursor"]}
    ).json()

    upcoming = [item["activity_id"] for item in first["items"] + second["items"]]
    assert upcoming == [str(ids[key]) for key in ("confirmed", "offered", "waitlisted")]
    assert second["next_cursor"] is None
    everything = world.client.get(path, headers=headers).json()["items"]
    assert len(everything) == 5


def test_empty_requests_are_recorded(world: World) -> None:
    no_area = world.user(area=False)
    no_interests = world.user(interests=())
    world.activities([soon(8)])

    for user, source in ((no_area, "interests"), (no_interests, "none")):
        body = world.get(user)
        assert body["items"] == []
        request = _request(body["recommendation_id"])
        assert request["candidate_count"] == 0
        assert request["context"]["pins_source"] == source
        assert _candidates(body["recommendation_id"]) == []


def test_response_is_not_cached_and_needs_a_signed_in_user(world: World) -> None:
    viewer = world.user()
    response = world.client.get(PATH, headers=world.headers(viewer))
    assert response.headers["Cache-Control"] == "no-store"
    assert world.client.get(PATH).status_code == 401


def test_a_deactivated_account_gets_no_recommendations(world: World) -> None:
    viewer = world.user()
    with Session(get_engine()) as session, session.begin():
        session.execute(
            text("UPDATE users SET account_status = 'disabled' WHERE id = :id"), {"id": viewer}
        )
    refused = world.client.get(PATH, headers=world.headers(viewer))
    assert refused.status_code == 401, refused.text
    error = refused.json()["error"]
    assert error.pop("request_id") == refused.headers["X-Request-ID"]
    assert error == {"code": "AUTH_REQUIRED", "message": "Authentication failed"}


def _consent(world: World, user: UUID, consent_type: str) -> str:
    response = world.client.post(
        "/api/v1/consents",
        headers=world.headers(user),
        json={"consent_type": consent_type, "consent_version": "test-1"},
    )
    assert response.status_code == 201, response.text
    consent_id: str = response.json()["id"]
    return consent_id


def _request_count(user: UUID) -> int:
    with Session(get_engine()) as session:
        count: int = session.execute(
            text("SELECT count(*) FROM recommendation_requests WHERE user_id = :u"), {"u": user}
        ).scalar_one()
        return count


def test_research_withdrawal_deletes_only_that_users_recommendation_data(world: World) -> None:
    viewer, other = world.user(research=False), world.user()
    world.activities([soon(12), soon(13)])
    research, terms = _consent(world, viewer, "research"), _consent(world, viewer, "terms")
    recommendation = world.get(viewer)["recommendation_id"]
    _age_request(recommendation)
    world.get(viewer)
    world.get(other)

    response = world.client.delete(f"/api/v1/consents/{terms}", headers=world.headers(viewer))
    assert response.status_code == 204
    assert _request_count(viewer) == 2

    response = world.client.delete(f"/api/v1/consents/{research}", headers=world.headers(viewer))
    assert response.status_code == 204
    assert _request_count(viewer) == 0
    assert _candidates(recommendation) == [] and _impressions(recommendation) == []
    assert _request_count(other) == 1
    assert [item["impression_id"] for item in world.get(viewer)["items"]] == [None, None]
    assert _request_count(viewer) == 0


def _age_request(request_id: str) -> None:
    with Session(get_engine()) as session, session.begin():
        session.execute(
            text(
                "UPDATE recommendation_requests SET generated_at = generated_at - "
                "interval '11 minutes' WHERE id = :id"
            ),
            {"id": request_id},
        )


def test_no_research_consent_still_serves_without_a_snapshot(world: World) -> None:
    viewer = world.user(research=False)
    _consent(world, viewer, "terms")
    ids = world.activities([soon(10), soon(11)])

    for _ in range(2):
        result = world.get(viewer)
        assert _ids(result) == ids
        assert [item["impression_id"] for item in result["items"]] == [None, None]
        assert _candidates(result["recommendation_id"]) == []
        assert _impressions(result["recommendation_id"]) == []
    assert _request_count(viewer) == 0


def test_consented_requests_reuse_snapshot_until_ten_minutes(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    viewer = world.user()
    world.activities([soon(10), soon(11)])
    instant = datetime.now(UTC)

    class Clock(datetime):
        @classmethod
        def now(cls, tz: Any = None) -> Self:
            return cls.fromtimestamp(instant.timestamp(), tz)

    monkeypatch.setattr(recommendations, "datetime", Clock)
    first = world.get(viewer)
    instant += timedelta(minutes=9, seconds=59)
    assert world.get(viewer) == first
    assert _request_count(viewer) == 1
    assert len(_candidates(first["recommendation_id"])) == 2
    assert len(_impressions(first["recommendation_id"])) == 2
    instant += timedelta(seconds=1)
    assert world.get(viewer)["recommendation_id"] != first["recommendation_id"]
    assert _request_count(viewer) == 2


@pytest.mark.parametrize("consented", [True, False])
def test_category_save_refreshes_next_snapshot_respecting_consent(
    world: World, consented: bool
) -> None:
    viewer = world.user(pins=("tabletop-games",), research=consented)
    first_game = world.activities([soon(10)])
    next_game = world.activities([soon(11)], category="sports")
    first = world.get(viewer)
    assert _ids(first) == first_game
    sports = str(_category("sports"))
    saved = world.client.put(
        "/api/v1/users/me/categories",
        headers=world.headers(viewer),
        json={"interests": [{"category_id": sports}], "pins": [sports]},
    )
    assert saved.status_code == 200, saved.text
    next_result = world.get(viewer)
    assert _ids(next_result) == next_game
    assert next_result["recommendation_id"] != first["recommendation_id"]
    if consented:
        assert world.get(viewer) == next_result
        assert _request_count(viewer) == 2
        assert len(_candidates(next_result["recommendation_id"])) == 1
        assert len(_impressions(next_result["recommendation_id"])) == 1
    else:
        assert _request_count(viewer) == 0
        assert next_result["items"][0]["impression_id"] is None


def test_concurrent_recommendations_write_one_snapshot(world: World) -> None:
    viewer = world.user()
    world.activities([soon(10), soon(11)])
    start = Barrier(5)

    def load() -> dict[str, Any]:
        start.wait(timeout=10)
        return world.get(viewer)

    with ThreadPoolExecutor(max_workers=5) as pool:
        results = [pool.submit(load) for _ in range(5)]
        bodies = [future.result(timeout=15) for future in results]
    assert all(body == bodies[0] for body in bodies)
    assert _request_count(viewer) == 1


def test_reuse_reads_fresh_views_and_invalidates_cancelled_activity(world: World) -> None:
    viewer = world.user()
    first_id, second_id = world.activities([soon(10), soon(11)])
    first = world.get(viewer)
    with Session(get_engine()) as session, session.begin():
        session.get_one(Activity, first_id).title = "Updated hall session"
    reused = world.get(viewer)
    assert reused["recommendation_id"] == first["recommendation_id"]
    assert reused["items"][0]["activity"]["title"] == "Updated hall session"
    with Session(get_engine()) as session, session.begin():
        cancelled = session.get_one(Activity, first_id)
        cancelled.status = "cancelled"
        cancelled.cancelled_at = datetime.now(UTC)
    reranked = world.get(viewer)
    assert _ids(reranked) == [second_id]
    assert reranked["recommendation_id"] != first["recommendation_id"]
    assert _request_count(viewer) == 2


def test_reuse_invalidates_when_home_area_changes(world: World) -> None:
    viewer = world.user()
    world.activities([soon(10)])
    first = world.get(viewer)
    with Session(get_engine()) as session, session.begin():
        session.get_one(User, viewer).home_area_id = None
    second = world.get(viewer)
    assert second["items"] == []
    assert second["recommendation_id"] != first["recommendation_id"]


def test_withdrawal_waits_for_an_inflight_snapshot(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    viewer = world.user()
    consent = _consent(world, viewer, "research")
    world.activities([soon(10)])
    writing, release, deleting = Event(), Event(), Event()
    add_request = recommend_repository.add_request

    def paused(*args: Any, **kwargs: Any) -> UUID:
        writing.set()
        assert release.wait(timeout=10)
        return add_request(*args, **kwargs)

    def withdraw() -> int:
        deleting.set()
        status: int = world.client.delete(
            f"/api/v1/consents/{consent}", headers=world.headers(viewer)
        ).status_code
        return status

    monkeypatch.setattr(recommend_repository, "add_request", paused)
    with ThreadPoolExecutor(max_workers=2) as pool:
        serve = pool.submit(world.get, viewer)
        try:
            assert writing.wait(timeout=10)
            deletion = pool.submit(withdraw)
            assert deleting.wait(timeout=10)
            with pytest.raises(TimeoutError):
                deletion.result(timeout=0.25)
        finally:
            release.set()
        result = serve.result(timeout=10)
        assert deletion.result(timeout=10) == 204
    assert result["items"][0]["impression_id"] is not None
    assert _request_count(viewer) == 0
    assert _candidates(result["recommendation_id"]) == []
    assert _impressions(result["recommendation_id"]) == []


EVENTS = f"{PATH}/events"


def _served(world: World) -> tuple[UUID, dict[str, Any], list[str]]:
    """Two cards served an hour ago, so client times after serving are in the past."""
    viewer = world.user()
    world.activities([soon(50), soon(51)])
    body = world.get(viewer)
    with Session(get_engine()) as session, session.begin():
        for table, column in (("requests", "generated_at"), ("impressions", "served_at")):
            key = "id" if table == "requests" else "recommendation_request_id"
            session.execute(
                text(
                    f"UPDATE recommendation_{table} SET {column} = {column} - interval '1 hour' "
                    f"WHERE {key} = :id"
                ),
                {"id": body["recommendation_id"]},
            )
    return viewer, body, [item["impression_id"] for item in body["items"]][:2]


def _post(world: World, user: UUID, events: list[dict[str, str]]) -> int:
    response = world.client.post(EVENTS, headers=world.headers(user), json={"events": events})
    if response.status_code != 204:
        assert response.json()["error"]["code"] == "VALIDATION_FAILED", response.text
    status: int = response.status_code
    return status


def _event(impression: str, kind: str, at: datetime) -> dict[str, str]:
    return {"impression_id": impression, "type": kind, "occurred_at": at.isoformat()}


def _times(body: dict[str, Any]) -> list[tuple[datetime | None, datetime | None]]:
    rows = _impressions(body["recommendation_id"])
    return [(row["viewed_at"], row["clicked_at"]) for row in rows]


def test_views_and_clicks_keep_the_earliest_observation(world: World) -> None:
    viewer, body, (first, second) = _served(world)
    served = _request(body["recommendation_id"])["generated_at"]
    t1, t2, t3 = (served + timedelta(seconds=s) for s in (5, 9, 20))

    assert _post(world, viewer, [_event(first, "view", t2), _event(second, "click", t3)]) == 204
    assert _post(world, viewer, [_event(first, "view", t3), _event(first, "view", t1)]) == 204
    assert _post(world, viewer, [_event(first, "click", t3), _event(first, "click", t3)]) == 204

    assert _times(body) == [(t1, t3), (None, t3)]  # a click never creates a view


def test_small_clock_skew_is_clamped_to_the_serving_time(world: World) -> None:
    viewer, body, (first, _) = _served(world)
    served = _request(body["recommendation_id"])["generated_at"]

    assert _post(world, viewer, [_event(first, "view", served - timedelta(minutes=2))]) == 204

    assert _times(body)[0] == (served, None)


def test_bad_batches_store_nothing(world: World) -> None:
    viewer, body, (first, second) = _served(world)
    foreign = _served(world)[2][0]
    served = _request(body["recommendation_id"])["generated_at"]
    ok = _event(first, "view", served + timedelta(seconds=3))

    for bad in (
        _event(foreign, "view", served + timedelta(seconds=3)),
        _event(str(uuid4()), "view", served + timedelta(seconds=3)),
        _event(second, "view", served - timedelta(minutes=10)),
        _event(second, "click", datetime.now(UTC) + timedelta(minutes=10)),
    ):
        assert _post(world, viewer, [ok, bad]) == 422
    naive = {**ok, "occurred_at": "2030-01-01T00:00:00"}
    for events in ([], [ok] * 51, [{**ok, "type": "join"}], [naive]):
        assert _post(world, viewer, events) == 422

    assert _times(body) == [(None, None), (None, None)]
    assert world.client.post(EVENTS, json={"events": [ok]}).status_code == 401


def test_concurrent_reports_keep_the_earliest_view(world: World) -> None:
    viewer, body, (first, _) = _served(world)
    served = _request(body["recommendation_id"])["generated_at"]
    times = [served + timedelta(seconds=30 - index) for index in range(8)]
    barrier = Barrier(len(times))

    def report(at: datetime) -> int:
        barrier.wait()
        return _post(world, viewer, [_event(first, "view", at)])

    with ThreadPoolExecutor(len(times)) as pool:
        assert set(pool.map(report, times)) == {204}

    assert _times(body)[0] == (min(times), None)


# RQ1 verification: replay from snapshots and metrics from the logged rows (ADR 0014).


def _replay(recommendation_id: str) -> list[Ranked]:
    """Re-rank a stored request from its context and candidate features only."""
    request = _request(recommendation_id)
    rows = _candidates(recommendation_id)
    context = UserContext(
        generated_at=request["generated_at"],
        home_area_id=UUID(request["context"]["home_area_id"]),
        pins=tuple(UUID(pin) for pin in request["context"]["pins"]),
        last_levels={
            UUID(row["features"]["category_id"]): row["features"]["last_level"]
            for row in rows
            if row["features"]["last_level"] is not None
        },
    )
    candidates = []
    for row in rows:
        values = row["features"]
        candidates.append(
            Candidate(
                activity_id=row["activity_id"],
                category_id=UUID(values["category_id"]),
                venue_id=UUID(values["venue_id"]),
                area_id=UUID(values["area_id"]),
                starts_at=datetime.fromisoformat(values["starts_at"]),
                ends_at=datetime.fromisoformat(values["ends_at"]),
                min_players=values["min_players"],
                max_players=values["max_players"],
                waitlist_capacity=values["waitlist_capacity"],
                fee_minor_units=values["fee_minor_units"],
                level=values["level"],
                occupied=values["occupied"],
                waitlisted=values["waitlisted"],
            )
        )
    inputs = {row["activity_id"]: Signals(**row["features"]["signals"]) for row in rows}
    ranker = scoring.ranker(False, inputs)
    assert request["ranker_version"] == ranker.version
    assert request["config_hash"] == config_hash(ranker.config)
    return ranker.rank(context, candidates)


def test_replay_from_the_snapshot_survives_pin_edits_and_reschedules(world: World) -> None:
    viewer = world.user(interests=("tabletop-games",), pins=("tabletop-games",))
    ids = world.activities([soon(20), soon(21), soon(22)])
    body = world.get(viewer)
    stored = _candidates(body["recommendation_id"])

    world.client.put(
        "/api/v1/users/me/category-prefs",
        headers=world.headers(viewer),
        json={"category_ids": [str(_category("sports"))]},
    ).raise_for_status()
    with Session(get_engine()) as session, session.begin():
        moved = soon(90)
        session.execute(
            text("UPDATE activities SET time_range = tstzrange(:a, :b) WHERE id = :id"),
            {"a": moved, "b": moved + timedelta(hours=2), "id": ids[0]},
        )
    assert ids[0] not in _ids(world.get(viewer))

    replayed = _replay(body["recommendation_id"])
    assert [(r.activity_id, r.rank, r.final_score) for r in replayed] == [
        (row["activity_id"], row["rank"], row["score"]) for row in stored
    ]
    assert [r.activity_id for r in replayed[:10]] == _ids(body) == ids


def test_logged_rows_reproduce_hand_computed_metrics(world: World) -> None:
    viewer = world.user()
    a, b, c = world.activities([soon(30), soon(31), soon(32)])
    first = world.get(viewer)
    (d,) = world.activities([soon(29)])
    _age_request(first["recommendation_id"])
    second = world.get(viewer)
    assert (_ids(first), _ids(second)) == ([a, b, c], [d, a, b, c])

    at = datetime.now(UTC)
    by_activity = {
        (body["recommendation_id"], item["activity"]["id"]): item["impression_id"]
        for body in (first, second)
        for item in body["items"]
    }

    def event(body: dict[str, Any], activity: UUID, kind: str) -> dict[str, str]:
        return _event(by_activity[(body["recommendation_id"], str(activity))], kind, at)

    assert (
        _post(
            world,
            viewer,
            [
                event(first, a, "view"),
                event(first, b, "view"),
                event(first, b, "click"),
                event(second, d, "view"),
                event(second, d, "click"),
                event(second, a, "click"),  # clicked without a qualifying view
                event(second, b, "view"),
            ],
        )
        == 204
    )

    lists = []
    with Session(get_engine()) as session:
        for body in (first, second):
            rows = session.execute(
                text(
                    "SELECT viewed_at IS NOT NULL, clicked_at IS NOT NULL "
                    "FROM recommendation_impressions WHERE recommendation_request_id = :id "
                    "ORDER BY position"
                ),
                {"id": body["recommendation_id"]},
            ).tuples()
            lists.append(list(rows))
    flat = [row for rows in lists for row in rows]
    viewed = [row for row in flat if row[0]]
    assert (len(flat), len(viewed)) == (7, 4)
    assert sum(clicked for _, clicked in viewed) / len(viewed) == 0.5  # viewed-impression CTR
    assert sum(1 for seen, clicked in flat if clicked and not seen) == 1

    def precision(rows: list[tuple[bool, bool]], k: int = 3) -> float:
        return sum(clicked for _, clicked in rows[:k]) / k

    def ndcg(rows: list[tuple[bool, bool]], k: int = 3) -> float:
        gains = [clicked for _, clicked in rows[:k]]
        dcg = sum(g / math.log2(i + 2) for i, g in enumerate(gains))
        ideal = sorted((clicked for _, clicked in rows), reverse=True)[:k]
        return dcg / sum(g / math.log2(i + 2) for i, g in enumerate(ideal))

    assert [precision(rows) for rows in lists] == [pytest.approx(1 / 3), pytest.approx(2 / 3)]
    assert [ndcg(rows) for rows in lists] == [
        pytest.approx(1 / math.log2(3)),
        pytest.approx(1.0),
    ]


def test_0016_upgrades_from_empty_and_downgrades(scratch: tuple[Connection, Config]) -> None:
    conn, config = scratch
    command.upgrade(config, "0016_recommendations")
    conn.commit()
    user, request, activity, missing = uuid4(), uuid4(), uuid4(), uuid4()
    rows = {"id": user, "venue": uuid4(), "activity": activity, "request": request}
    for statement in (
        """INSERT INTO users (id, email, password_hash, display_name)
        VALUES (:id, 'rec@example.com', 'x', 'Rec')""",
        """INSERT INTO venues (id, name, address, area_id)
        SELECT :venue, 'Hall', 'x', id FROM regions WHERE code = 'my-kl-city-centre'""",
        """INSERT INTO activities (id, organiser_id, category_id, venue_id, title, description,
            time_range, min_players, max_players, waitlist_capacity, fee_minor_units,
            skill_min, skill_max, status, public_slug)
        SELECT :activity, :id, id, :venue, 'Session', '',
            tstzrange('2030-01-01 10:00+00', '2030-01-01 11:00+00'), 1, 4, 0, 0, 1, 5,
            'published', 'Rec0000001'
        FROM categories WHERE code = 'futsal'""",
        """INSERT INTO recommendation_requests (id, request_id, user_id, ranker_version,
            config_hash, feature_schema, candidate_count, context, generated_at)
        VALUES (:request, 'r', :id, 'v', repeat('a', 64), 's', 1, '{}', now())""",
        """INSERT INTO recommendation_candidates VALUES (:request, :activity, 1, 0, '{}')""",
    ):
        conn.execute(text(statement), rows)
    conn.commit()
    impression = text("""
        INSERT INTO recommendation_impressions (id, recommendation_request_id, activity_id,
            position, relevance_score, final_score, served_at, viewed_at)
        VALUES (gen_random_uuid(), :request, :activity, :position, 0, 0, now(), :viewed)
    """)
    for params in (
        {"activity": missing, "position": 1, "viewed": None},  # not a stored candidate
        {"activity": activity, "position": 0, "viewed": None},
        {"activity": activity, "position": 1, "viewed": datetime(2000, 1, 1, tzinfo=UTC)},
    ):
        with pytest.raises(IntegrityError):
            conn.execute(impression, {"request": request, **params})
        conn.rollback()
    served = {"request": request, "activity": activity, "position": 1, "viewed": None}
    conn.execute(impression, served)
    conn.commit()
    with pytest.raises(IntegrityError):
        conn.execute(text("UPDATE recommendation_requests SET config_hash = repeat('G', 64)"))
    conn.rollback()

    command.upgrade(config, "0017_recommendation_reuse")
    conn.commit()
    legacy = conn.execute(
        text("SELECT candidate_count, params_hash FROM recommendation_requests WHERE id = :id"),
        {"id": request},
    ).one()
    assert legacy == (1, None)
    index = conn.scalar(
        text("SELECT to_regclass('ix_recommendation_requests_user_params_generated')")
    )
    assert index is not None
    conn.commit()
    command.downgrade(config, "0016_recommendations")
    conn.commit()

    conn.execute(text("DELETE FROM activities WHERE id = :id"), {"id": activity})
    assert conn.execute(text("SELECT count(*) FROM recommendation_candidates")).scalar_one() == 0
    assert conn.execute(text("SELECT count(*) FROM recommendation_requests")).scalar_one() == 1
    conn.execute(text("DELETE FROM users WHERE id = :id"), {"id": user})
    for table in ("requests", "candidates", "impressions"):
        assert conn.execute(text(f"SELECT count(*) FROM recommendation_{table}")).scalar_one() == 0
    conn.commit()

    command.downgrade(config, "0015_category_prefs")
    conn.commit()
    assert conn.execute(text("SELECT to_regclass('recommendation_requests')")).scalar_one() is None
    command.upgrade(config, "head")
    conn.commit()


def test_widening_visibility_updates_browse_and_for_you_immediately(world: World) -> None:
    viewer = world.user()
    activity_id = world.activities([soon(10)])[0]
    with Session(get_engine()) as session, session.begin():
        session.get_one(Activity, activity_id).visibility = "invite_only"
    assert _ids(world.get(viewer)) == []

    def listed() -> list[str]:
        return [
            row["id"]
            for row in world.client.get(
                "/api/v1/activities",
                headers=world.headers(viewer),
                params={"area_id": world.area_id},
            ).json()["items"]
        ]

    assert listed() == []
    url = f"/api/v1/activities/{activity_id}"
    headers = world.headers(world.host_id)
    assert (
        world.client.patch(
            url, headers=headers, json={"version": 1, "visibility": "unlisted"}
        ).status_code
        == 200
    )
    assert listed() == []
    assert _ids(world.get(viewer)) == []
    assert (
        world.client.patch(
            url, headers=headers, json={"version": 2, "visibility": "public"}
        ).status_code
        == 200
    )
    assert listed() == [str(activity_id)]
    assert _ids(world.get(viewer)) == [activity_id]
