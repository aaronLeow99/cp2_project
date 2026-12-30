"""T-W3.02: join attribution (source, impression_id, O1 consent) and `ActivityView.viewer`."""

import os
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.main import app
from gatherx.modules.activities.models import Activity, Category, Venue
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp.models import RsvpStatusHistory
from gatherx.modules.share import service as share_service
from gatherx.modules.users.models import User

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated PostgreSQL database",
    ),
]

HOST, ADA, BEN, CAI, DAN = range(5)


@dataclass
class World:
    client: TestClient
    users: list[UUID]
    secret: str
    category: UUID
    venue: UUID
    slots: int = 0

    def headers(self, actor: int, key: str | None = None) -> dict[str, str]:
        token = issue_access_token(self.users[actor], self.secret, datetime.now(UTC))
        headers = {"Authorization": f"Bearer {token}"}
        if key is not None:
            headers["Idempotency-Key"] = key
        return headers

    def activity(
        self, *, max_players: int = 2, waitlist: int = 1, level: str = "all_levels"
    ) -> UUID:
        activity_id = uuid4()
        # Each activity gets its own slot, so one user's bookings never overlap (INV-03).
        self.slots += 1
        starts = datetime.now(UTC) + timedelta(days=2, hours=3 * self.slots)
        with Session(get_engine()) as session, session.begin():
            session.add(
                Activity(
                    id=activity_id,
                    organiser_id=self.users[HOST],
                    category_id=self.category,
                    venue_id=self.venue,
                    title="Viewer test",
                    description="",
                    status="published",
                    time_range=Range(starts, starts + timedelta(hours=2)),
                    min_players=1,
                    max_players=max_players,
                    waitlist_capacity=waitlist,
                    fee_minor_units=0,
                    level=level,
                )
            )
        return activity_id

    def join(self, actor: int, activity: UUID, **body: object) -> Any:
        return self.client.post(
            f"/api/v1/activities/{activity}/rsvps",
            headers=self.headers(actor, f"join-{uuid4()}"),
            # Sports asks for a level (ADR 0026).
            json={"version": 1, "level": "beginner", **body},
        )

    def leave(self, actor: int, rsvp: dict[str, Any]) -> Any:
        return self.client.post(
            f"/api/v1/rsvps/{rsvp['id']}/cancel",
            headers=self.headers(actor),
            json={"version": rsvp["version"]},
        )

    def viewer(self, actor: int, activity: UUID) -> dict[str, Any]:
        response = self.client.get(f"/api/v1/activities/{activity}", headers=self.headers(actor))
        assert response.status_code == 200, response.text
        viewer: dict[str, Any] = response.json()["viewer"]
        return viewer

    def consent(self, actor: int) -> str:
        response = self.client.post(
            "/api/v1/consents",
            headers=self.headers(actor),
            json={"consent_type": "research", "consent_version": "test-1"},
        )
        assert response.status_code == 201, response.text
        consent_id: str = response.json()["id"]
        return consent_id

    def impression(self, actor: int, activity: UUID) -> UUID:
        """One served impression of this activity for this user, as For You stores it."""
        request_id, impression_id = uuid4(), uuid4()
        now = datetime.now(UTC)
        with Session(get_engine()) as session, session.begin():
            session.execute(
                text("""
                INSERT INTO recommendation_requests (id, request_id, user_id, ranker_version,
                    config_hash, feature_schema, candidate_count, context, generated_at)
                VALUES (:id, 'test', :user, 'test-v0', repeat('0', 64), 'test', 1, '{}', :now)
                """),
                {"id": request_id, "user": self.users[actor], "now": now},
            )
            session.execute(
                text("""
                INSERT INTO recommendation_candidates (recommendation_request_id, activity_id,
                    rank, score, features)
                VALUES (:request, :activity, 1, 1.0, '{}')
                """),
                {"request": request_id, "activity": activity},
            )
            session.execute(
                text("""
                INSERT INTO recommendation_impressions (id, recommendation_request_id,
                    activity_id, position, relevance_score, final_score, served_at)
                VALUES (:id, :request, :activity, 1, 1.0, 1.0, :now)
                """),
                {"id": impression_id, "request": request_id, "activity": activity, "now": now},
            )
        return impression_id

    def join_rows(self, rsvp_id: str) -> list[tuple[str | None, UUID | None]]:
        with Session(get_engine()) as session:
            rows = session.execute(
                select(RsvpStatusHistory.source, RsvpStatusHistory.impression_id)
                .where(
                    RsvpStatusHistory.rsvp_id == UUID(rsvp_id), RsvpStatusHistory.reason == "join"
                )
                .order_by(RsvpStatusHistory.created_at, RsvpStatusHistory.id)
            ).all()
        return [(row[0], row[1]) for row in rows]


@pytest.fixture
def world() -> Iterator[World]:
    secret = token_urlsafe(48)
    users = [uuid4() for _ in range(5)]
    venue = uuid4()
    with Session(get_engine()) as session, session.begin():
        category = session.scalars(select(Category.id).where(Category.code == "sports")).one()
        area = session.scalars(select(Region.id).where(Region.code == "my-kl-city-centre")).one()
        session.add_all(
            User(
                id=user_id,
                email=f"{user_id.hex}@example.com",
                password_hash="fixture",
                display_name=f"Viewer test {index}",
                # CAI never verified the email address.
                email_verified_at=None if index == CAI else datetime.now(UTC),
            )
            for index, user_id in enumerate(users)
        )
        session.flush()
        session.add(
            Venue(
                id=venue,
                name=f"Viewer venue {venue}",
                address="1 Test Road",
                area_id=area,
                created_by=users[HOST],
            )
        )
    app.dependency_overrides[get_signing_key] = lambda: secret
    try:
        with TestClient(app) as client:
            yield World(client, users, secret, category, venue)
    finally:
        app.dependency_overrides.pop(get_signing_key)


# Join attribution -------------------------------------------------------------------------


def test_join_with_consent_stores_source_and_own_impression(world: World) -> None:
    activity = world.activity()
    world.consent(ADA)
    impression = world.impression(ADA, activity)
    joined = world.join(ADA, activity, source="for_you", impression_id=str(impression))
    assert joined.status_code == 201, joined.text
    assert world.join_rows(joined.json()["id"]) == [("for_you", impression)]


def test_an_impression_not_served_to_this_user_for_this_activity_is_dropped(world: World) -> None:
    activity, other = world.activity(), world.activity()
    world.consent(ADA)
    world.consent(BEN)
    someone_elses = world.impression(BEN, activity)
    another_activity = world.impression(ADA, other)
    first = world.join(ADA, activity, source="for_you", impression_id=str(someone_elses))
    assert first.status_code == 201, first.text
    assert world.join_rows(first.json()["id"]) == [("for_you", None)]
    unknown = world.join(BEN, other, source="search", impression_id=str(another_activity))
    assert unknown.status_code == 201, unknown.text
    assert world.join_rows(unknown.json()["id"]) == [("search", None)]


def test_without_research_consent_no_attribution_is_stored(world: World) -> None:
    activity = world.activity()
    impression = world.impression(ADA, activity)
    joined = world.join(ADA, activity, source="for_you", impression_id=str(impression))
    assert joined.status_code == 201, joined.text
    assert world.join_rows(joined.json()["id"]) == [(None, None)]


def test_withdrawing_research_consent_clears_join_attribution(world: World) -> None:
    activity = world.activity()
    consent = world.consent(ADA)
    impression = world.impression(ADA, activity)
    joined = world.join(ADA, activity, source="for_you", impression_id=str(impression))
    assert world.join_rows(joined.json()["id"]) == [("for_you", impression)]
    withdrawn = world.client.delete(f"/api/v1/consents/{consent}", headers=world.headers(ADA))
    assert withdrawn.status_code == 204, withdrawn.text
    assert world.join_rows(joined.json()["id"]) == [(None, None)]
    with Session(get_engine()) as session:
        assert (
            session.scalar(
                text("SELECT count(*) FROM recommendation_impressions WHERE id = :id"),
                {"id": impression},
            )
            == 0
        )


def test_each_join_keeps_its_own_source(world: World) -> None:
    activity = world.activity()
    world.consent(ADA)
    first = world.join(ADA, activity, source="for_you")
    assert world.leave(ADA, first.json()).status_code == 200
    again = world.client.post(
        f"/api/v1/activities/{activity}/rsvps",
        headers=world.headers(ADA, "rejoin"),
        json={"version": 1, "source": "explore", "level": "beginner"},
    )
    assert again.status_code == 201, again.text
    assert again.json()["id"] == first.json()["id"]  # a re-join reuses the RSVP row (§7.2)
    assert world.join_rows(first.json()["id"]) == [("for_you", None), ("explore", None)]


def test_the_old_join_body_still_works_and_unknown_values_are_refused(world: World) -> None:
    activity = world.activity()
    old = world.join(ADA, activity)  # {"version": 1}, as the frozen Android app sends
    assert old.status_code == 201, old.text
    assert world.join_rows(old.json()["id"]) == [(None, None)]
    for body in ({"source": "billboard"}, {"impression_id": "not-a-uuid"}, {"extra": 1}):
        refused = world.join(BEN, activity, **body)
        assert refused.status_code == 422, body


# ActivityView.viewer -----------------------------------------------------------------------


def test_viewer_roles_and_actions_follow_the_booking(world: World) -> None:
    activity = world.activity(max_players=1, waitlist=1)
    assert world.viewer(HOST, activity) == {
        "role": "host",
        "rsvp": None,
        "actions": ["manage"],
        "join_blocked": None,
        "last_level": None,
    }
    assert world.viewer(ADA, activity) == {
        "role": "visitor",
        "rsvp": None,
        "actions": ["join"],
        "join_blocked": None,
        "last_level": None,
    }
    member = world.join(ADA, activity).json()
    viewer = world.viewer(ADA, activity)
    assert (viewer["role"], viewer["actions"]) == ("member", ["leave"])
    assert (viewer["rsvp"]["id"], viewer["rsvp"]["version"]) == (member["id"], member["version"])
    assert world.viewer(BEN, activity)["actions"] == ["join_waitlist"]
    queued = world.join(BEN, activity).json()
    viewer = world.viewer(BEN, activity)
    assert (viewer["role"], viewer["actions"], viewer["rsvp"]["status"]) == (
        "waitlisted",
        ["leave"],
        "waitlisted",
    )
    # The seat frees: BEN is offered it, with a deadline.
    assert world.leave(ADA, member).status_code == 200
    viewer = world.viewer(BEN, activity)
    assert (viewer["role"], viewer["actions"]) == ("offered", ["accept_offer", "decline_offer"])
    assert viewer["rsvp"]["id"] == queued["id"]
    assert viewer["rsvp"]["offer_expires_at"] is not None
    # ADA left; the seat is offered and the waitlist has room again.
    assert world.viewer(ADA, activity)["actions"] == ["join_waitlist"]


def test_waitlist_position_is_computed_when_read(world: World) -> None:
    activity = world.activity(max_players=1, waitlist=3)
    member = world.join(ADA, activity).json()
    assert world.viewer(ADA, activity)["rsvp"]["position"] is None
    first = world.join(BEN, activity).json()
    world.join(DAN, activity)
    assert world.viewer(BEN, activity)["rsvp"]["position"] == 1
    assert world.viewer(DAN, activity)["rsvp"]["position"] == 2
    # Someone ahead leaves the waitlist: the next read moves DAN up.
    assert world.leave(BEN, first).status_code == 200
    assert world.viewer(DAN, activity)["rsvp"]["position"] == 1
    # The seat frees and DAN is offered it: an offer has no queue position.
    assert world.leave(ADA, member).status_code == 200
    viewer = world.viewer(DAN, activity)
    assert (viewer["role"], viewer["rsvp"]["position"]) == ("offered", None)


def test_viewer_is_in_lists_too(world: World) -> None:
    activity = world.activity()
    world.join(ADA, activity)
    page = world.client.get(
        "/api/v1/activities", headers=world.headers(ADA), params={"limit": 100}
    ).json()
    mine = next(item for item in page["items"] if item["id"] == str(activity))
    assert mine["viewer"]["role"] == "member"


def test_join_blocked_says_why(world: World) -> None:
    full = world.activity(max_players=1, waitlist=0)
    world.join(ADA, full)
    assert world.viewer(BEN, full) == {
        "role": "visitor",
        "rsvp": None,
        "actions": [],
        "join_blocked": "full",
        "last_level": None,
    }
    assert world.viewer(CAI, world.activity())["join_blocked"] == "email_not_verified"
    # A level never blocks joining: a mismatch is only a note (ADR 0026 decision 4).
    advanced = world.activity(level="advanced")
    assert world.viewer(BEN, advanced)["join_blocked"] is None
    assert world.viewer(BEN, advanced)["actions"] == ["join"]
    started = world.activity()
    member = world.join(ADA, started).json()
    with Session(get_engine()) as session, session.begin():
        session.execute(
            text("""
            UPDATE activities SET time_range = tstzrange(now() - interval '1 hour',
                now() + interval '1 hour') WHERE id = :id
            """),
            {"id": started},
        )
    assert world.viewer(BEN, started)["join_blocked"] == "started"
    assert world.viewer(ADA, started)["actions"] == []  # no leaving once it has started
    assert member["status"] == "confirmed"


def test_a_withdrawn_member_sees_why_a_cancelled_activity_cannot_be_joined(world: World) -> None:
    activity = world.activity()
    world.join(ADA, activity)
    cancelled = world.client.post(
        f"/api/v1/activities/{activity}/cancel", headers=world.headers(HOST), json={"version": 1}
    )
    assert cancelled.status_code == 200, cancelled.text
    assert cancelled.json()["viewer"]["role"] == "host"
    assert world.viewer(ADA, activity) == {
        "role": "visitor",
        "rsvp": None,
        "actions": [],
        "join_blocked": "cancelled",
        "last_level": "beginner",  # from the withdrawn booking, to pre-fill a future join
    }


@pytest.mark.parametrize("source", ["share_link", "explore", "search", "other", None])
def test_only_for_you_accepts_even_an_owned_impression(world: World, source: str | None) -> None:
    activity = world.activity()
    world.consent(ADA)
    impression = world.impression(ADA, activity)
    joined = world.join(ADA, activity, source=source, impression_id=str(impression))
    assert joined.status_code == 201
    assert world.join_rows(joined.json()["id"]) == [(source, None)]


def test_legacy_join_without_attribution_stores_nulls(world: World) -> None:
    activity = world.activity()
    world.consent(ADA)
    joined = world.join(ADA, activity)
    assert joined.status_code == 201
    assert world.join_rows(joined.json()["id"]) == [(None, None)]


def _share_refs(world: World, activity_id: UUID, visibility: str) -> tuple[str, str]:
    with Session(get_engine()) as session, session.begin():
        activity = session.get(Activity, activity_id)
        assert activity is not None
        activity.visibility = visibility
        activity.title = 'A <game> & "friends"'
        activity.description = "private activity details"
        activity.payment_note = "private bank account"
        activity.cancellation_reason = "private cancellation reason"
        slug = activity.public_slug
    return f"/share/activity/{slug}", f"/api/v1/share/activity/{slug}"


@pytest.mark.parametrize("visibility", ["public", "unlisted", "invite_only"])
def test_inv20_share_preview_and_og_whitelist(world: World, visibility: str) -> None:
    html_path, api_path = _share_refs(world, world.activity(), visibility)
    crawler = world.client.get(html_path, headers={"User-Agent": "Chat preview crawler"})
    browser = world.client.get(
        html_path + f"?ref={world.users[ADA]}",
        headers={"User-Agent": "Web browser", **world.headers(HOST)},
    )
    assert crawler.status_code == browser.status_code == 200
    assert crawler.text == browser.text
    assert crawler.headers["referrer-policy"] == "no-referrer"
    assert str(world.users[ADA]) not in crawler.text
    assert ('<meta name="robots" content="noindex">' in browser.text) == (visibility != "public")
    api = world.client.get(api_path, headers=world.headers(HOST))
    if visibility == "invite_only":
        different = world.client.get("/share/activity/not-a-slug")
        assert crawler.text == different.text
        assert api.status_code == 404
        assert api.headers["cache-control"] == "no-store"
        assert api.json()["error"]["code"] == "ACTIVITY_NOT_FOUND"
    else:
        assert api.status_code == 200
        assert "A &lt;game&gt; &amp; &quot;friends&quot;" in browser.text
        assert "/og/gatherx.png" in browser.text
        assert set(api.json()) == {
            "title",
            "unlisted",
            "starts_at",
            "ends_at",
            "fee_minor_units",
            "currency",
            "occupied",
            "max_players",
            "category_code",
            "category_name",
            "category_icon",
            "area_name",
            "cover_url",
        }
        assert api.json()["cover_url"] is None
    for private in (
        "1 Test Road",
        "Viewer venue",
        "private bank account",
        "private activity details",
        "private cancellation reason",
        "payment_note",
        "latitude",
        "participant",
    ):
        assert private not in browser.text
        assert private not in api.text


@pytest.mark.parametrize("status", ["cancelled", "completed", "draft"])
def test_closed_share_urls_return_the_generic_html(world: World, status: str) -> None:
    activity_id = world.activity()
    html_path, api_path = _share_refs(world, activity_id, "public")
    with Session(get_engine()) as session, session.begin():
        activity = session.get(Activity, activity_id)
        assert activity is not None
        activity.status = status
    assert world.client.get(html_path).text == world.client.get("/share/activity/not-a-slug").text
    assert world.client.get(api_path).status_code == 404


def test_inv20_calendar_export_whitelist_and_access(world: World) -> None:
    activity_id = world.activity(max_players=1)
    confirmed = world.join(ADA, activity_id)
    waiting = world.join(BEN, activity_id)
    assert confirmed.json()["status"] == "confirmed"
    assert waiting.json()["status"] == "waitlisted"
    with Session(get_engine()) as session, session.begin():
        activity = session.get_one(Activity, activity_id)
        activity.title = "友谊赛, finals; A\\B\r\nLOCATION:injected"
        activity.description = "private activity details"
        activity.payment_note = "private bank account"
        activity.cancellation_reason = "private cancellation reason"
        slug = activity.public_slug
    url = f"/api/v1/activities/{slug}/ics"
    assert world.client.get(url).status_code == 401
    assert world.client.get(url, headers=world.headers(CAI)).status_code == 404

    def properties(actor: int, endpoint: str) -> dict[str, str]:
        response = world.client.get(endpoint, headers=world.headers(actor))
        assert response.status_code == 200, response.text
        assert response.headers["content-type"].startswith("text/calendar")
        assert response.headers["content-disposition"] == 'attachment; filename="gatherx.ics"'
        assert response.headers["cache-control"] == "no-store"
        assert b"\r\n" in response.content
        assert all(len(line) <= 75 for line in response.content.split(b"\r\n"))
        lines = response.text.replace("\r\n ", "").splitlines()
        result = dict(line.split(":", 1) for line in lines[1:-1])
        assert set(result) == {
            "BEGIN",
            "END",
            "VERSION",
            "PRODID",
            "CALSCALE",
            "METHOD",
            "UID",
            "DTSTAMP",
            "SEQUENCE",
            "DTSTART",
            "DTEND",
            "SUMMARY",
            "URL",
            "STATUS",
        }
        assert len(lines) == 16
        assert result["SUMMARY"] == r"友谊赛\, finals\; A\\B\nLOCATION:injected"
        assert result["URL"].endswith(f"/a/{slug}")
        for private in (
            "1 Test Road",
            "Viewer venue",
            "private bank account",
            "private activity details",
            "private cancellation reason",
            str(world.users[ADA]),
            str(world.users[HOST]),
        ):
            assert private not in response.text
        return result

    initial = properties(HOST, url)
    assert properties(ADA, f"/api/v1/activities/{activity_id}/ics")["UID"] == initial["UID"]
    assert properties(BEN, url)["UID"] == initial["UID"]
    assert world.leave(ADA, confirmed.json()).status_code == 200
    assert world.client.get(url, headers=world.headers(ADA)).status_code == 404
    with Session(get_engine()) as session, session.begin():
        activity = session.get_one(Activity, activity_id)
        activity.time_range = Range(
            activity.starts_at + timedelta(days=1), activity.ends_at + timedelta(days=1)
        )
        activity.schedule_version += 1
    updated = properties(BEN, url)
    assert updated["UID"] == initial["UID"]
    assert int(updated["SEQUENCE"]) == int(initial["SEQUENCE"]) + 1
    assert updated["DTSTART"] != initial["DTSTART"]
    assert updated["DTEND"] != initial["DTEND"]


def test_share_clicks_only_keep_daily_ref_buckets(world: World) -> None:
    activity_id = world.activity()
    html_path, api_path = _share_refs(world, activity_id, "unlisted")
    ref = str(world.users[ADA])
    assert world.client.get(html_path + "?ref=" + ref).status_code == 200
    assert world.client.get(api_path).status_code == 200
    endpoint = api_path + "/click"
    with ThreadPoolExecutor(max_workers=4) as pool:
        responses = list(
            pool.map(
                lambda _: world.client.post(
                    endpoint, json={"ref": ref}, headers={"User-Agent": "sentinel"}
                ),
                range(4),
            )
        )
    assert all(response.status_code == 204 for response in responses)
    assert world.client.post(endpoint, json={"ref": "invalid"}).status_code == 204
    assert world.client.post(endpoint, json={"ref": str(uuid4())}).status_code == 204
    assert world.client.post(endpoint, json={}).status_code == 204
    _, hidden = _share_refs(world, activity_id, "invite_only")
    assert world.client.post(hidden + "/click", json={"ref": ref}).status_code == 204
    with Session(get_engine()) as session, session.begin():
        rows = session.execute(
            text("SELECT * FROM share_clicks WHERE target_id = :id"), {"id": activity_id}
        )
        assert set(rows.keys()) == {"link_type", "target_id", "ref_user_id", "day", "count"}
        counts = {str(row["ref_user_id"]): row["count"] for row in rows.mappings()}
        assert counts == {ref: 4, str(UUID(int=0)): 3}
        session.execute(text("DELETE FROM share_clicks WHERE target_id = :id"), {"id": activity_id})


def test_share_click_rate_limit_discards_over_limit_per_ip_and_slug(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    from redis.exceptions import RedisError

    from gatherx.core.redis_client import get_redis

    first_id = world.activity()
    second_id = world.activity()
    _, first_api = _share_refs(world, first_id, "public")
    _, second_api = _share_refs(world, second_id, "public")
    first_click = first_api + "/click"
    second_click = second_api + "/click"
    ref = str(world.users[ADA])

    def total_clicks(activity_id: UUID) -> int:
        with Session(get_engine()) as session:
            value = session.scalar(
                text("SELECT COALESCE(SUM(count), 0) FROM share_clicks WHERE target_id = :id"),
                {"id": activity_id},
            )
            return int(value or 0)

    try:
        with (
            TestClient(app, client=("198.51.100.1", 50000)) as client_a,
            TestClient(app, client=("198.51.100.2", 50000)) as client_b,
        ):
            # In-limit requests increment the count.
            for _ in range(share_service.CLICK_LIMIT):
                assert client_a.post(first_click, json={"ref": ref}).status_code == 204
            assert total_clicks(first_id) == share_service.CLICK_LIMIT

            # Over-limit requests for the same (IP, slug) still return 204 and do not count.
            for _ in range(3):
                assert client_a.post(first_click, json={"ref": ref}).status_code == 204
            assert total_clicks(first_id) == share_service.CLICK_LIMIT

            # A different IP has its own budget for the same slug.
            for _ in range(2):
                assert client_b.post(first_click, json={"ref": ref}).status_code == 204
            assert total_clicks(first_id) == share_service.CLICK_LIMIT + 2

            # The first IP has an independent budget for a different slug.
            for _ in range(2):
                assert client_a.post(second_click, json={"ref": ref}).status_code == 204
            assert total_clicks(second_id) == 2

            # Redis outage silently discards without erroring or writing unbounded counts.
            def fail_eval(*_args: object, **_kwargs: object) -> object:
                raise RedisError("redis unavailable")

            monkeypatch.setattr(get_redis(), "eval", fail_eval)
            assert client_b.post(second_click, json={"ref": ref}).status_code == 204
            assert total_clicks(second_id) == 2
    finally:
        with Session(get_engine()) as session, session.begin():
            session.execute(
                text("DELETE FROM share_clicks WHERE target_id IN (:first, :second)"),
                {"first": first_id, "second": second_id},
            )
