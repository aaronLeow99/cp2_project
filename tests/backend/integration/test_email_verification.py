"""Email verification and password recovery endpoints (T-W1.05, system_design §9.3, §15.1)."""

import os
import re
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from hashlib import sha256
from secrets import token_urlsafe
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy import Connection, delete, select, text
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine, get_session
from gatherx.core.security import get_signing_key
from gatherx.core.web_session import (
    ACCESS_COOKIE,
    CLIENT_HEADER,
    CSRF_COOKIE,
    CSRF_HEADER,
    REFRESH_COOKIE,
)
from gatherx.integrations import smtp
from gatherx.main import app
from gatherx.modules.auth import service as auth_service
from gatherx.modules.auth.models import EmailToken
from gatherx.modules.users.models import User
from gatherx.outbox import service as outbox_service
from gatherx.worker import dispatch

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated database and Redis",
    ),
]
AUTH = "/api/v1/auth"
ORIGIN = "https://gatherx.test"
LINK = re.compile(r"https://gatherx\.test/(verify-email|reset-password)#token=([A-Za-z0-9_-]+)")


@dataclass
class Flow:
    db: Connection
    client: TestClient
    sent: list[EmailMessage] = field(default_factory=list)

    def register(self, email: str, password: str) -> None:
        body = {"email": email, "password": password, "display_name": "Mail flow"}
        assert self.client.post(f"{AUTH}/register", json=body).status_code == 202

    def login(self, email: str, password: str) -> Response:
        response: Response = self.client.post(
            f"{AUTH}/login", json={"email": email, "password": password}
        )
        return response

    def deliver(self) -> list[tuple[str, str, str]]:
        """Run the delivery drain; return (recipient, page, token) for each new email."""
        start = len(self.sent)
        dispatch.drain_email()
        found = []
        for message in self.sent[start:]:
            match = LINK.search(message.get_content())
            assert match is not None
            found.append((str(message["To"]), match.group(1), match.group(2)))
        return found

    def user(self, email: str) -> User:
        with Session(bind=self.db, join_transaction_mode="create_savepoint") as session:
            return session.scalars(select(User).where(User.email == email)).one()

    def scalar(self, sql: str, **params: object) -> object:
        return self.db.execute(text(sql), params).scalar()


@pytest.fixture
def flow(monkeypatch: pytest.MonkeyPatch) -> Iterator[Flow]:
    """API calls, outbox and delivery share one connection that is rolled back afterwards."""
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
                result = Flow(db, client)
                monkeypatch.setattr(smtp, "send", result.sent.append)
                yield result
        finally:
            transaction.rollback()
            get_settings.cache_clear()


def _email() -> str:
    return f"{uuid4().hex}@example.com"


def test_new_account_verifies_once_and_can_sign_in_before_verifying(flow: Flow) -> None:
    email, password = _email(), token_urlsafe(18)
    flow.register(email, password)
    assert flow.user(email).email_verified_at is None
    # Unverified accounts (the frozen Android app included) sign in as before.
    assert flow.login(email, password).status_code == 200
    [(recipient, page, token)] = flow.deliver()
    assert (recipient, page) == (email, "verify-email")

    assert flow.client.post(f"{AUTH}/verify-email", json={"token": token}).status_code == 204
    assert flow.user(email).email_verified_at is not None
    replay = flow.client.post(f"{AUTH}/verify-email", json={"token": token})
    assert replay.status_code == 422
    assert replay.json()["error"]["code"] == "VALIDATION_FAILED"
    # A duplicate registration sends nothing and answers the same.
    flow.register(email, password)
    assert flow.deliver() == []


def test_email_tokens_are_stored_only_as_hashes(flow: Flow) -> None:
    email = _email()
    flow.register(email, token_urlsafe(18))
    flow.client.post(f"{AUTH}/forgot-password", json={"email": email})
    links = flow.deliver()
    assert {page for _, page, _ in links} == {"verify-email", "reset-password"}
    stored = set(
        flow.db.execute(
            text(
                "SELECT token_hash FROM email_tokens"
                " WHERE user_id = (SELECT id FROM users WHERE email = :email)"
            ),
            {"email": email},
        ).scalars()
    )
    assert stored == {sha256(token.encode()).hexdigest() for _, _, token in links}
    rows = str(
        flow.scalar(
            "SELECT json_agg(t)::text FROM email_tokens t"
            " WHERE t.user_id = (SELECT id FROM users WHERE email = :email)",
            email=email,
        )
    )
    rows += str(flow.scalar("SELECT json_agg(o)::text FROM outbox_events o"))
    for _, _, token in links:
        assert token not in rows


def test_verification_and_reset_links_expire(flow: Flow) -> None:
    email, password = _email(), token_urlsafe(18)
    flow.register(email, password)
    flow.client.post(f"{AUTH}/forgot-password", json={"email": email})
    links = {page: token for _, page, token in flow.deliver()}
    rows = flow.db.execute(
        text(
            "SELECT purpose, expires_at - clock_timestamp() AS life FROM email_tokens"
            " WHERE user_id = (SELECT id FROM users WHERE email = :email)"
        ),
        {"email": email},
    )
    lifetimes = {row.purpose: row.life for row in rows}
    assert timedelta(hours=23, minutes=59) < lifetimes["verify_email"] <= timedelta(hours=24)
    assert timedelta(minutes=59) < lifetimes["reset_password"] <= timedelta(hours=1)

    flow.db.execute(
        text(
            "UPDATE email_tokens SET expires_at = clock_timestamp()"
            " WHERE user_id = (SELECT id FROM users WHERE email = :email)"
        ),
        {"email": email},
    )
    expired_verify = flow.client.post(f"{AUTH}/verify-email", json={"token": links["verify-email"]})
    expired_reset = flow.client.post(
        f"{AUTH}/reset-password",
        json={"token": links["reset-password"], "password": token_urlsafe(18)},
    )
    assert expired_verify.status_code == expired_reset.status_code == 422
    assert flow.user(email).email_verified_at is None
    assert flow.login(email, password).status_code == 200


def test_forgot_password_answers_the_same_for_unknown_and_known_accounts(flow: Flow) -> None:
    email = _email()
    flow.register(email, token_urlsafe(18))
    flow.deliver()
    disabled = _email()
    flow.register(disabled, token_urlsafe(18))
    flow.deliver()
    flow.db.execute(
        text("UPDATE users SET account_status = 'disabled' WHERE email = :e"), {"e": disabled}
    )

    answers = []
    for address in (email, _email(), disabled, email.upper()):
        response = flow.client.post(f"{AUTH}/forgot-password", json={"email": address})
        headers = {k: v for k, v in response.headers.items() if k not in {"x-request-id", "date"}}
        answers.append((response.status_code, response.content, headers))
    assert all(answer == answers[0] for answer in answers)
    assert answers[0][:2] == (202, b'{"status":"accepted"}')
    # Only the active, existing account gets a link; the newest one supersedes the first.
    sent = flow.deliver()
    assert [(recipient, page) for recipient, page, _ in sent] == [(email, "reset-password")]


def test_reset_password_revokes_every_refresh_session(flow: Flow) -> None:
    email, old, new = _email(), token_urlsafe(18), token_urlsafe(18)
    flow.register(email, old)
    flow.deliver()
    refresh_tokens = [flow.login(email, old).json()["refresh_token"] for _ in range(3)]
    assert flow.client.post(f"{AUTH}/forgot-password", json={"email": email}).status_code == 202
    [(_, page, token)] = flow.deliver()
    assert page == "reset-password"

    too_short = flow.client.post(f"{AUTH}/reset-password", json={"token": token, "password": "x"})
    assert too_short.status_code == 422
    reset = flow.client.post(f"{AUTH}/reset-password", json={"token": token, "password": new})
    assert reset.status_code == 204
    user = flow.user(email)
    assert (
        flow.scalar(
            "SELECT count(*) FROM refresh_tokens WHERE user_id = :u AND revoked_at IS NULL",
            u=user.id,
        )
        == 0
    )
    for refresh_token in refresh_tokens:
        response = flow.client.post(f"{AUTH}/refresh", json={"refresh_token": refresh_token})
        assert response.status_code == 401
    assert flow.login(email, old).status_code == 401
    assert flow.login(email, new).status_code == 200
    replay = flow.client.post(f"{AUTH}/reset-password", json={"token": token, "password": old})
    assert replay.status_code == 422
    assert flow.login(email, new).status_code == 200


def test_tokens_only_work_for_their_purpose_and_newest_link(flow: Flow) -> None:
    email = _email()
    flow.register(email, token_urlsafe(18))
    [(_, _, first)] = flow.deliver()
    flow.client.post(f"{AUTH}/forgot-password", json={"email": email})
    [(_, _, reset)] = flow.deliver()
    wrong = flow.client.post(f"{AUTH}/verify-email", json={"token": reset})
    assert wrong.status_code == 422
    wrong = flow.client.post(
        f"{AUTH}/reset-password", json={"token": first, "password": token_urlsafe(18)}
    )
    assert wrong.status_code == 422

    assert flow.client.post(f"{AUTH}/resend-verification", json={"email": email}).status_code == 202
    [(_, page, second)] = flow.deliver()
    assert page == "verify-email"
    assert flow.client.post(f"{AUTH}/verify-email", json={"token": first}).status_code == 422
    assert flow.client.post(f"{AUTH}/verify-email", json={"token": second}).status_code == 204
    unknown = flow.client.post(f"{AUTH}/verify-email", json={"token": token_urlsafe(32)})
    assert unknown.status_code == 422


def test_resend_answers_the_same_and_mails_only_unverified_accounts(flow: Flow) -> None:
    verified, unverified = _email(), _email()
    for address in (verified, unverified):
        flow.register(address, token_urlsafe(18))
    flow.deliver()
    flow.db.execute(
        text("UPDATE users SET email_verified_at = now() WHERE email = :e"), {"e": verified}
    )
    for address in (verified, unverified, _email()):
        response = flow.client.post(f"{AUTH}/resend-verification", json={"email": address})
        assert (response.status_code, response.json()) == (202, {"status": "accepted"})
    assert [recipient for recipient, _, _ in flow.deliver()] == [unverified]


@pytest.mark.parametrize("action", ["forgot-password", "resend-verification"])
def test_mail_requests_are_rate_limited_per_address(flow: Flow, action: str) -> None:
    for address in (_email(), f"{uuid4().hex}@unknown.example.com"):
        for _ in range(3):
            assert flow.client.post(f"{AUTH}/{action}", json={"email": address}).status_code == 202
        limited = flow.client.post(f"{AUTH}/{action}", json={"email": address})
        assert limited.status_code == 429
        assert limited.json()["error"]["code"] == "RATE_LIMITED"


def test_browser_requests_need_csrf_and_reset_clears_the_session(flow: Flow) -> None:
    email, password = _email(), token_urlsafe(18)
    flow.register(email, password)
    [(_, _, verify)] = flow.deliver()
    client = flow.client
    assert client.get(f"{AUTH}/csrf", headers={CLIENT_HEADER: "web"}).status_code == 204

    def headers() -> dict[str, str]:
        return {CLIENT_HEADER: "web", "Origin": ORIGIN, CSRF_HEADER: client.cookies[CSRF_COOKIE]}

    no_csrf = {CLIENT_HEADER: "web", "Origin": ORIGIN}
    for path, body in (
        ("verify-email", {"token": verify}),
        ("forgot-password", {"email": email}),
        ("resend-verification", {"email": email}),
        ("reset-password", {"token": verify, "password": token_urlsafe(18)}),
    ):
        assert client.post(f"{AUTH}/{path}", json=body, headers=no_csrf).status_code == 403
        foreign = {**headers(), "Origin": "https://evil.test"}
        assert client.post(f"{AUTH}/{path}", json=body, headers=foreign).status_code == 403
    assert flow.user(email).email_verified_at is None
    assert flow.deliver() == []

    verified = client.post(f"{AUTH}/verify-email", json={"token": verify}, headers=headers())
    assert verified.status_code == 204
    login = client.post(
        f"{AUTH}/login", json={"email": email, "password": password}, headers=headers()
    )
    assert login.status_code == 204 and REFRESH_COOKIE in client.cookies
    forgot = client.post(f"{AUTH}/forgot-password", json={"email": email}, headers=headers())
    assert forgot.status_code == 202
    [(_, _, reset)] = flow.deliver()
    new_password = token_urlsafe(18)
    done = client.post(
        f"{AUTH}/reset-password", json={"token": reset, "password": new_password}, headers=headers()
    )
    assert done.status_code == 204
    assert all(name not in client.cookies for name in (ACCESS_COOKIE, REFRESH_COOKIE, CSRF_COOKIE))


@pytest.fixture
def committed_reset() -> Iterator[tuple[str, str]]:
    """A committed account with a known reset token, for real concurrent transactions."""
    user_id, email, raw = uuid4(), _email(), token_urlsafe(32)
    with Session(get_engine()) as session, session.begin():
        session.add(User(id=user_id, email=email, password_hash="x", display_name="Race"))
        session.flush()
        session.add(
            EmailToken(
                id=uuid4(),
                user_id=user_id,
                purpose="reset_password",
                token_hash=sha256(raw.encode()).hexdigest(),
                expires_at=datetime.now(UTC) + timedelta(hours=1),
            )
        )
    try:
        yield email, raw
    finally:
        with Session(get_engine()) as session, session.begin():
            session.execute(delete(User).where(User.id == user_id))


def test_simultaneous_use_of_one_reset_link_succeeds_once(
    committed_reset: tuple[str, str],
) -> None:
    email, raw = committed_reset
    barrier = Barrier(2)
    passwords = [token_urlsafe(18), token_urlsafe(18)]

    def reset(password: str) -> int:
        with TestClient(app) as client:
            barrier.wait(timeout=10)
            body = {"token": raw, "password": password}
            code: int = client.post(f"{AUTH}/reset-password", json=body).status_code
            return code

    secret = token_urlsafe(48)
    app.dependency_overrides[get_signing_key] = lambda: secret
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            codes = [f.result(timeout=20) for f in [pool.submit(reset, p) for p in passwords]]
        assert sorted(codes) == [204, 422]
        winner = passwords[codes.index(204)]
        with TestClient(app) as client:
            login = client.post(f"{AUTH}/login", json={"email": email, "password": winner})
            assert login.status_code == 200
    finally:
        app.dependency_overrides.pop(get_signing_key)
    with Session(get_engine()) as session:
        used = session.scalar(select(EmailToken.used_at).join(User).where(User.email == email))
    assert used is not None
