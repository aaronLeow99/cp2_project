"""A verified email gates creating and joining activities (system_design §15.1, T-W1.05)."""

import os
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from secrets import token_urlsafe
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.core.web_session import ACCESS_COOKIE, CLIENT_HEADER, CSRF_COOKIE, CSRF_HEADER
from gatherx.main import app
from gatherx.modules.activities.models import Activity, Venue
from gatherx.modules.auth.models import EmailToken
from gatherx.modules.users.models import User, UserRole

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated PostgreSQL database and Redis",
    ),
]
ORIGIN = "https://gatherx.test"
ACTIVITIES = "/api/v1/activities"
PROFILE = "/api/v1/users/me"
FUTSAL = "498d10d3-df01-4dec-a2bc-2c181696f57c"
START = datetime(2042, 5, 3, 10, tzinfo=UTC)


@dataclass(frozen=True)
class Accounts:
    client: TestClient
    key: str
    verified: UUID  # organiser, verified (an account backfilled by migration 0012)
    unverified: UUID  # organiser who registered after T-W1.05 and has not verified yet
    participant: UUID  # unverified participant (registered after T-W1.05)
    venue_name: str

    def bearer(self, user_id: UUID) -> dict[str, str]:
        token = issue_access_token(user_id, self.key, datetime.now(UTC))
        return {"Authorization": f"Bearer {token}"}

    def draft(self) -> dict[str, object]:
        return {
            "category_id": FUTSAL,
            "title": "Gate test",
            "starts_at": START.isoformat(),
            "ends_at": (START + timedelta(hours=1)).isoformat(),
            "min_players": 2,
            "max_players": 8,
            "venue": {
                "name": self.venue_name,
                "address": "Gate court",
                "latitude": 3.13,
                "longitude": 101.68,
            },
        }

    def side_effects(self) -> tuple[object, ...]:
        with Session(get_engine()) as session:
            return (
                session.scalar(select(Activity.id).where(Activity.organiser_id == self.unverified)),
                session.scalar(select(Venue.id).where(Venue.name == self.venue_name)),
            )


@pytest.fixture
def accounts(monkeypatch: pytest.MonkeyPatch) -> Iterator[Accounts]:
    monkeypatch.setenv("WEB_ORIGIN", ORIGIN)
    get_settings.cache_clear()
    key = token_urlsafe(48)
    ids = [uuid4() for _ in range(3)]
    roles = ("organiser", "organiser", "participant")
    verified_at = (datetime.now(UTC), None, None)
    with Session(get_engine()) as session, session.begin():
        for user_id, role, at in zip(ids, roles, verified_at, strict=True):
            session.add(
                User(
                    id=user_id,
                    email=f"{user_id}@example.com",
                    password_hash="fixture",
                    display_name="Gate test",
                    email_verified_at=at,
                )
            )
            session.flush()
            session.add(UserRole(user_id=user_id, role=role))
    monkeypatch.setitem(app.dependency_overrides, get_signing_key, lambda: key)
    venue_name = f"Gate test {uuid4()}"
    try:
        with TestClient(app, base_url=ORIGIN) as client:
            yield Accounts(client, key, ids[0], ids[1], ids[2], venue_name)
    finally:
        get_settings.cache_clear()
        owned = "SELECT id FROM activities WHERE organiser_id = ANY(:ids)"
        with Session(get_engine()) as session, session.begin():
            for statement in (
                f"DELETE FROM scheduled_tasks WHERE activity_id IN ({owned})",
                f"DELETE FROM outbox_events WHERE payload->>'activity_id' IN "
                f"(SELECT id::text FROM ({owned}) AS a)",
                "DELETE FROM rsvp_status_history WHERE rsvp_id IN "
                f"(SELECT id FROM rsvps WHERE activity_id IN ({owned}))",
                "DELETE FROM rsvp_request_receipts WHERE user_id = ANY(:ids)",
                f"DELETE FROM rsvps WHERE activity_id IN ({owned})",
                "DELETE FROM activities WHERE organiser_id = ANY(:ids)",
            ):
                session.execute(text(statement), {"ids": ids})
            session.execute(delete(Venue).where(Venue.name == venue_name))
            session.execute(delete(User).where(User.id.in_(ids)))


def test_unverified_email_cannot_create_an_activity_with_bearer_or_cookies(
    accounts: Accounts,
) -> None:
    client = accounts.client
    denied = client.post(
        ACTIVITIES, headers=accounts.bearer(accounts.unverified), json=accounts.draft()
    )
    assert denied.status_code == 403
    error = denied.json()["error"]
    assert error["code"] == "EMAIL_NOT_VERIFIED"
    assert error["request_id"] == denied.headers["X-Request-ID"]

    # Browser client: access cookie plus CSRF header and Origin.
    assert client.get("/api/v1/auth/csrf", headers={CLIENT_HEADER: "web"}).status_code == 204
    access = issue_access_token(accounts.unverified, accounts.key, datetime.now(UTC))
    client.cookies.set(ACCESS_COOKIE, access)
    browser = {"Origin": ORIGIN, CSRF_HEADER: client.cookies[CSRF_COOKIE]}
    denied = client.post(ACTIVITIES, headers=browser, json=accounts.draft())
    assert (denied.status_code, denied.json()["error"]["code"]) == (403, "EMAIL_NOT_VERIFIED")
    assert client.get(PROFILE).json()["email_verified"] is False
    client.cookies.clear()

    # No activity, inline venue or outbox event was written.
    assert accounts.side_effects() == (None, None)

    # A verified organiser is unaffected.
    created = client.post(
        ACTIVITIES, headers=accounts.bearer(accounts.verified), json=accounts.draft()
    )
    assert created.status_code == 201, created.text
    assert client.get(PROFILE, headers=accounts.bearer(accounts.verified)).json()["email_verified"]


def test_verifying_the_email_unlocks_create(accounts: Accounts) -> None:
    raw = _verify(accounts.unverified)
    headers = accounts.bearer(accounts.unverified)
    client = accounts.client
    assert client.get(PROFILE, headers=headers).json()["email_verified"] is False
    assert client.post("/api/v1/auth/verify-email", json={"token": raw}).status_code == 204
    assert client.get(PROFILE, headers=headers).json()["email_verified"] is True
    created = client.post(ACTIVITIES, headers=headers, json=accounts.draft())
    assert created.status_code == 201, created.text


def _verify(user_id: UUID) -> str:
    """Store a usable verification token for the account and return its secret."""
    raw = token_urlsafe(32)
    with Session(get_engine()) as session, session.begin():
        session.add(
            EmailToken(
                id=uuid4(),
                user_id=user_id,
                purpose="verify_email",
                token_hash=sha256(raw.encode()).hexdigest(),
                expires_at=datetime.now(UTC) + timedelta(hours=24),
            )
        )
    return raw


def test_unverified_email_cannot_join_until_verified(accounts: Accounts) -> None:
    client = accounts.client
    owner = accounts.bearer(accounts.verified)
    created = client.post(ACTIVITIES, headers=owner, json=accounts.draft())
    assert created.status_code == 201, created.text
    activity = created.json()
    published = client.post(
        f"{ACTIVITIES}/{activity['id']}/publish",
        headers=owner,
        json={"version": activity["version"]},
    )
    assert published.status_code == 200, published.text
    path = f"{ACTIVITIES}/{activity['id']}/rsvps"
    body = {"version": published.json()["version"]}
    key = f"gate-{uuid4()}"
    joiner = {**accounts.bearer(accounts.participant), "Idempotency-Key": key}

    denied = client.post(path, headers=joiner, json=body)
    assert denied.status_code == 403
    error = denied.json()["error"]
    assert error["code"] == "EMAIL_NOT_VERIFIED"
    assert error["request_id"] == denied.headers["X-Request-ID"]

    # Browser client: access cookie plus CSRF header and Origin.
    assert client.get("/api/v1/auth/csrf", headers={CLIENT_HEADER: "web"}).status_code == 204
    client.cookies.set(
        ACCESS_COOKIE, issue_access_token(accounts.participant, accounts.key, datetime.now(UTC))
    )
    browser = {
        "Origin": ORIGIN,
        CSRF_HEADER: client.cookies[CSRF_COOKIE],
        "Idempotency-Key": f"gate-{uuid4()}",
    }
    denied = client.post(path, headers=browser, json=body)
    assert (denied.status_code, denied.json()["error"]["code"]) == (403, "EMAIL_NOT_VERIFIED")
    client.cookies.clear()

    # Nothing was written: no RSVP, no idempotency receipt, no outbox event.
    with Session(get_engine()) as session:
        for sql in (
            "SELECT count(*) FROM rsvps WHERE user_id = :u",
            "SELECT count(*) FROM rsvp_request_receipts WHERE user_id = :u",
            "SELECT count(*) FROM outbox_events WHERE payload->>'user_id' = CAST(:u AS text)",
        ):
            assert session.scalar(text(sql), {"u": accounts.participant}) == 0, sql

    # After verifying, the same request (same idempotency key) joins.
    raw = _verify(accounts.participant)
    assert client.post("/api/v1/auth/verify-email", json={"token": raw}).status_code == 204
    joined = client.post(path, headers=joiner, json=body)
    assert joined.status_code == 201, joined.text
    assert joined.json()["status"] == "confirmed"
