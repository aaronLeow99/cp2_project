import os
from collections.abc import Iterator
from dataclasses import dataclass
from secrets import token_urlsafe
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, update
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key
from gatherx.main import app
from gatherx.modules.auth import service
from gatherx.modules.users.models import User

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated database and Redis",
    ),
]
LOGIN = "/api/v1/auth/login"


@dataclass(frozen=True)
class Account:
    client: TestClient
    email: str
    username: str
    password: str


@pytest.fixture
def account() -> Iterator[Account]:
    email = f"{uuid4().hex}@example.com"
    username = f"u_{uuid4().hex[:12]}"
    password = token_urlsafe(24)
    secret = token_urlsafe(48)
    app.dependency_overrides[get_signing_key] = lambda: secret
    try:
        with TestClient(app) as client:
            registered = client.post(
                "/api/v1/auth/register",
                json={"email": email, "password": password, "display_name": "Username login"},
            )
            assert registered.status_code == 202
            with Session(get_engine()) as session, session.begin():
                session.execute(update(User).where(User.email == email).values(username=username))
            yield Account(client, email, username, password)
    finally:
        app.dependency_overrides.pop(get_signing_key)
        with Session(get_engine()) as session, session.begin():
            session.execute(delete(User).where(User.email == email))


def test_sign_in_with_username_or_email(account: Account) -> None:
    client = account.client
    for body in (
        {"username": account.username},
        {"username": f"  {account.username.upper()} "},
        {"email": account.email},  # what the frozen Android app sends
        {"email": account.email.upper()},
    ):
        response = client.post(LOGIN, json={**body, "password": account.password})
        assert response.status_code == 200, body
        assert response.json()["token_type"] == "bearer"


def test_identifier_is_exactly_one_of_email_or_username(account: Account) -> None:
    for body in (
        {"password": account.password},
        {"email": account.email, "username": account.username, "password": account.password},
        {"email": None, "username": None, "password": account.password},
    ):
        response = account.client.post(LOGIN, json=body)
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "VALIDATION_FAILED"


def test_unknown_or_wrong_username_answers_like_a_wrong_password(
    account: Account, monkeypatch: pytest.MonkeyPatch
) -> None:
    verified: list[str] = []
    real_verify = service._PASSWORDS.verify

    def spy(password: str, digest: str) -> bool:
        verified.append(digest)
        return real_verify(password, digest)

    monkeypatch.setattr(service._PASSWORDS, "verify", spy)
    answers = [
        account.client.post(LOGIN, json={"username": name, "password": password})
        for name, password in (
            (f"nobody_{uuid4().hex[:8]}", account.password),  # unknown
            ("bad name!", account.password),  # malformed: looked up, not rejected
            (account.username, "wrong password"),
        )
    ]
    assert {(a.status_code, a.json()["error"]["code"]) for a in answers} == {(401, "AUTH_REQUIRED")}
    assert len({a.json()["error"]["message"] for a in answers}) == 1
    # Every attempt hashed once: an unknown name runs the dummy hash.
    assert len(verified) == 3


def test_rate_limit_is_shared_by_email_and_username(account: Account) -> None:
    wrong = "wrong password"
    for attempt in range(10):
        body = {"email": account.email} if attempt % 2 else {"username": account.username}
        response = account.client.post(LOGIN, json={**body, "password": wrong})
        assert response.status_code == 401
    for body in ({"username": account.username}, {"email": account.email}):
        response = account.client.post(LOGIN, json={**body, "password": account.password})
        assert response.status_code == 429
        assert response.json()["error"]["code"] == "RATE_LIMITED"


def test_sign_in_follows_a_username_change(account: Account) -> None:
    client, password = account.client, account.password
    signed_in = client.post(LOGIN, json={"username": account.username, "password": password})
    headers = {"Authorization": f"Bearer {signed_in.json()['access_token']}"}
    new = f"n{uuid4().hex[:12]}"
    changed = client.put("/api/v1/users/me/username", headers=headers, json={"username": new})
    assert changed.status_code == 200

    assert client.post(LOGIN, json={"username": new, "password": password}).status_code == 200
    # The old name leads to the profile, not to a sign-in.
    old = client.post(LOGIN, json={"username": account.username, "password": password})
    assert old.status_code == 401
    # Nobody is signed out by a change of name.
    assert client.get("/api/v1/users/me", headers=headers).status_code == 200
