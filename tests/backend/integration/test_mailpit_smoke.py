"""Delivery smoke test: the real SMTP adapter sends to Mailpit (compose.yaml, CI service).

Proves that sign-up and recovery mail reaches the capture inbox through the outbox, and that the
captured links work: signup -> email -> verify -> create an activity; forgot -> email -> reset ->
sign in. Mailpit has no relay, so nothing leaves it. Other tests fake the SMTP adapter.
"""

import os
import re
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, text
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine, get_session
from gatherx.core.security import get_signing_key
from gatherx.main import app
from gatherx.modules.auth import service as auth_service
from gatherx.outbox import service as outbox_service
from gatherx.worker import dispatch

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with PostgreSQL, Redis and Mailpit (make dev)",
    ),
]
AUTH = "/api/v1/auth"
MAILPIT = os.environ.get("MAILPIT_API_URL", "http://127.0.0.1:8025")
ORIGIN = "https://gatherx.test"
LINK = re.compile(r"https://gatherx\.test/(verify-email|reset-password)#token=([A-Za-z0-9_-]+)")


@pytest.fixture
def mailpit() -> Iterator[httpx.Client]:
    with httpx.Client(base_url=MAILPIT, timeout=5) as client:
        # Capture only: the inbox must not forward mail anywhere.
        assert client.get("/api/v1/webui").json()["MessageRelay"]["Enabled"] is False
        yield client


@pytest.fixture
def api(monkeypatch: pytest.MonkeyPatch) -> Iterator[tuple[TestClient, Connection]]:
    """API, outbox and delivery on one connection that is rolled back; SMTP is real."""
    secret = token_urlsafe(48)
    monkeypatch.setenv("WEB_ORIGIN", ORIGIN)
    get_settings.cache_clear()
    with get_engine().connect() as db:
        transaction = db.begin()
        db.execute(
            text("CREATE TEMP TABLE outbox_events (LIKE public.outbox_events INCLUDING ALL)")
        )

        def test_session() -> Iterator[Session]:
            with Session(bind=db, join_transaction_mode="create_savepoint") as session:
                yield session

        monkeypatch.setitem(app.dependency_overrides, get_session, test_session)
        monkeypatch.setitem(app.dependency_overrides, get_signing_key, lambda: secret)
        monkeypatch.setattr(auth_service, "get_engine", lambda: db)
        monkeypatch.setattr(outbox_service, "get_engine", lambda: db)
        monkeypatch.setattr(dispatch, "get_signing_key", lambda: secret)
        try:
            with TestClient(app, base_url=ORIGIN) as client:
                yield client, db
        finally:
            transaction.rollback()
            get_settings.cache_clear()


def _captured(mailpit: httpx.Client, address: str, subject: str) -> tuple[str, str]:
    """Deliver due mail, then read the newest message to `address` from Mailpit."""
    assert dispatch.drain_email() >= 1
    found = mailpit.get("/api/v1/search", params={"query": f'to:"{address}" subject:"{subject}"'})
    messages = found.json()["messages"]
    assert messages, f"no '{subject}' email to {address} in Mailpit"
    message = mailpit.get(f"/api/v1/message/{messages[0]['ID']}").json()
    assert [to["Address"] for to in message["To"]] == [address]
    match = LINK.search(message["Text"])
    assert match is not None, message["Text"]
    return match.group(1), match.group(2)


def test_signup_verify_create_and_recovery_through_mailpit(
    api: tuple[TestClient, Connection], mailpit: httpx.Client
) -> None:
    client, db = api
    address = f"smoke-{uuid4().hex}@example.com"
    password, new_password = token_urlsafe(18), token_urlsafe(18)
    try:
        body = {"email": address, "password": password, "display_name": "Smoke"}
        assert client.post(f"{AUTH}/register", json=body).status_code == 202
        page, token = _captured(mailpit, address, "Verify your GatherX email")
        assert page == "verify-email"

        login = client.post(f"{AUTH}/login", json={"email": address, "password": password})
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
        # The organiser role stands in for D-12 until T-W3.01 removes the role check.
        db.execute(
            text(
                "INSERT INTO user_roles (user_id, role) "
                "SELECT id, 'organiser' FROM users WHERE email = :email"
            ),
            {"email": address},
        )
        start = datetime(2043, 1, 4, 10, tzinfo=UTC)
        draft = {
            "category_id": "498d10d3-df01-4dec-a2bc-2c181696f57c",
            "title": "Smoke futsal",
            "starts_at": start.isoformat(),
            "ends_at": (start + timedelta(hours=1)).isoformat(),
            "min_players": 2,
            "max_players": 8,
            "venue": {
                "name": f"Smoke {uuid4()}",
                "address": "Smoke court",
                "latitude": 3.1,
                "longitude": 101.6,
            },
        }
        denied = client.post("/api/v1/activities", headers=headers, json=draft)
        assert denied.json()["error"]["code"] == "EMAIL_NOT_VERIFIED"
        assert client.post(f"{AUTH}/verify-email", json={"token": token}).status_code == 204
        assert client.post("/api/v1/activities", headers=headers, json=draft).status_code == 201

        assert client.post(f"{AUTH}/forgot-password", json={"email": address}).status_code == 202
        page, token = _captured(mailpit, address, "Reset your GatherX password")
        assert page == "reset-password"
        reset = {"token": token, "password": new_password}
        assert client.post(f"{AUTH}/reset-password", json=reset).status_code == 204
        old = client.post(f"{AUTH}/login", json={"email": address, "password": password})
        new = client.post(f"{AUTH}/login", json={"email": address, "password": new_password})
        assert (old.status_code, new.status_code) == (401, 200)
    finally:
        found = mailpit.get("/api/v1/search", params={"query": f'to:"{address}"'}).json()
        ids = [message["ID"] for message in found["messages"]]
        if ids:
            mailpit.request("DELETE", "/api/v1/messages", json={"IDs": ids})
