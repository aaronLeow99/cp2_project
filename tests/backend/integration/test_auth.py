import os
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from threading import Barrier
from uuid import UUID, uuid4

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.main import app
from gatherx.modules.auth.models import RefreshToken
from gatherx.modules.auth.schemas import TokenPair
from gatherx.modules.users.models import User

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated database and Redis",
    ),
]
AUTH = "/api/v1/auth"


@pytest.fixture
def account() -> Iterator[tuple[str, str, str]]:
    email = f"{uuid4().hex}@example.com"
    password = token_urlsafe(24)
    jwt_secret = token_urlsafe(48)
    app.dependency_overrides[get_signing_key] = lambda: jwt_secret
    try:
        yield email, password, jwt_secret
    finally:
        app.dependency_overrides.pop(get_signing_key)
        with Session(get_engine()) as session, session.begin():
            session.execute(delete(User).where(User.email == email))


def _register_and_login(client: TestClient, email: str, password: str) -> TokenPair:
    credentials = {"email": email, "password": password}
    registered = client.post(
        f"{AUTH}/register", json={**credentials, "display_name": "Test account"}
    )
    assert registered.status_code == 202
    logged_in = client.post(f"{AUTH}/login", json=credentials)
    assert logged_in.status_code == 200
    return TokenPair.model_validate(logged_in.json())


def test_registration_login_token_rotation_and_logout(account: tuple[str, str, str]) -> None:
    email, password, secret = account
    credentials = {"email": email, "password": password}
    with TestClient(app) as client:
        register = client.post(
            f"{AUTH}/register",
            json={**credentials, "email": email.upper(), "display_name": "Tester"},
        )
        duplicate = client.post(f"{AUTH}/register", json={**credentials, "display_name": "Other"})
        assert register.status_code == duplicate.status_code == 202
        assert register.json() == duplicate.json() == {"status": "accepted"}
        unknown = client.post(
            f"{AUTH}/login", json={**credentials, "email": f"{uuid4().hex}@example.com"}
        )
        wrong_password = client.post(f"{AUTH}/login", json={**credentials, "password": "wrong"})
        assert unknown.status_code == wrong_password.status_code == 401
        assert (
            unknown.json()["error"]["code"]
            == wrong_password.json()["error"]["code"]
            == "AUTH_REQUIRED"
        )
        assert unknown.json()["error"]["message"] == wrong_password.json()["error"]["message"]

        login = client.post(f"{AUTH}/login", json=credentials)
        assert login.status_code == 200
        assert login.headers["Cache-Control"] == "no-store"
        first = login.json()["refresh_token"]
        jwt_payload = jwt.decode(
            login.json()["access_token"], secret, algorithms=["HS256"], issuer="gatherx"
        )
        assert jwt_payload["exp"] - jwt_payload["iat"] == 900
        independent = client.post(f"{AUTH}/login", json=credentials).json()["refresh_token"]

        with Session(get_engine()) as session:
            user = session.scalars(select(User).where(User.email == email)).one()
            assert str(user.id) == jwt_payload["sub"]
            assert user.display_name == "Tester"
            assert user.password_hash is not None
            assert user.password_hash.startswith("$argon2id$")
            saved = session.scalars(
                select(RefreshToken).where(RefreshToken.user_id == user.id)
            ).all()
            assert len(saved) == 2
            assert all(item.token_hash not in {first, independent} for item in saved)
            assert all(item.expires_at > datetime.now(UTC) + timedelta(days=29) for item in saved)

        refreshed = client.post(f"{AUTH}/refresh", json={"refresh_token": first})
        assert refreshed.status_code == 200
        assert refreshed.headers["Cache-Control"] == "no-store"
        replacement = refreshed.json()["refresh_token"]
        assert replacement != first
        assert client.post(f"{AUTH}/refresh", json={"refresh_token": first}).status_code == 401
        assert (
            client.post(f"{AUTH}/refresh", json={"refresh_token": replacement}).status_code == 401
        )

        standalone = client.post(f"{AUTH}/refresh", json={"refresh_token": independent})
        assert standalone.status_code == 200
        payload = {"refresh_token": standalone.json()["refresh_token"]}
        assert client.post(f"{AUTH}/logout", json=payload).status_code == 204
        assert client.post(f"{AUTH}/logout", json=payload).status_code == 204
        assert client.post(f"{AUTH}/refresh", json=payload).status_code == 401


def test_concurrent_refresh_replay_revokes_the_winning_token(account: tuple[str, str, str]) -> None:
    email, password, _ = account
    with TestClient(app) as client:
        token = _register_and_login(client, email, password).refresh_token

    barrier = Barrier(2)

    def rotate() -> tuple[int, str | None]:
        with TestClient(app) as client:
            barrier.wait(timeout=10)
            response = client.post(f"{AUTH}/refresh", json={"refresh_token": token})
            return response.status_code, response.json().get("refresh_token")

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = [
            result.result(timeout=15) for result in [pool.submit(rotate), pool.submit(rotate)]
        ]
    assert sorted(code for code, _ in results) == [200, 401]
    winner = next(token for code, token in results if code == 200)
    assert winner is not None
    with TestClient(app) as client:
        assert client.post(f"{AUTH}/refresh", json={"refresh_token": winner}).status_code == 401


def test_rate_limits_and_expired_refresh_tokens(account: tuple[str, str, str]) -> None:
    email, password, _ = account
    credentials = {"email": email, "password": password}
    with TestClient(app) as client:
        for _ in range(5):
            assert (
                client.post(
                    f"{AUTH}/register", json={**credentials, "display_name": "Rate test"}
                ).status_code
                == 202
            )
        response = client.post(
            f"{AUTH}/register", json={**credentials, "display_name": "Rate test"}
        )
        assert response.status_code == 429
        assert response.json()["error"]["code"] == "RATE_LIMITED"

        login = client.post(f"{AUTH}/login", json=credentials)
        assert login.status_code == 200
        with Session(get_engine()) as session, session.begin():
            user_id = session.scalar(select(User.id).where(User.email == email))
            session.execute(
                update(RefreshToken)
                .where(RefreshToken.user_id == user_id)
                .values(
                    expires_at=datetime.now(UTC) - timedelta(seconds=1),
                )
            )
        assert (
            client.post(
                f"{AUTH}/refresh", json={"refresh_token": login.json()["refresh_token"]}
            ).status_code
            == 401
        )
        for _ in range(9):
            assert (
                client.post(f"{AUTH}/login", json={**credentials, "password": "wrong"}).status_code
                == 401
            )
        assert client.post(f"{AUTH}/login", json=credentials).status_code == 429


def test_access_tokens_require_current_expiry_and_configured_signing_key(
    account: tuple[str, str, str],
) -> None:
    email, password, signing_key = account
    with TestClient(app) as client:
        pair = _register_and_login(client, email, password)
        path = "/api/v1/users/me"
        profile = client.get(path, headers={"Authorization": f"Bearer {pair.access_token}"})
        assert profile.status_code == 200
        user_id = UUID(profile.json()["id"])
        now = datetime.now(UTC)
        expired = issue_access_token(user_id, signing_key, now - timedelta(minutes=16))
        different_key = issue_access_token(user_id, token_urlsafe(48), now)
        for token in (expired, different_key):
            response = client.get(path, headers={"Authorization": f"Bearer {token}"})
            assert response.status_code == 401
            assert response.json()["error"]["code"] == "AUTH_REQUIRED"

        refreshed = client.post(f"{AUTH}/refresh", json={"refresh_token": pair.refresh_token})
        assert refreshed.status_code == 200
        replacement = TokenPair.model_validate(refreshed.json())
        assert (
            client.get(
                path, headers={"Authorization": f"Bearer {replacement.access_token}"}
            ).status_code
            == 200
        )


def test_disabled_account_cannot_use_existing_access_or_refresh_credentials(
    account: tuple[str, str, str],
) -> None:
    email, password, _ = account
    with TestClient(app) as client:
        pair = _register_and_login(client, email, password)
        headers = {"Authorization": f"Bearer {pair.access_token}"}
        path = "/api/v1/users/me"
        assert client.get(path, headers=headers).status_code == 200
        with Session(get_engine()) as session, session.begin():
            session.execute(
                update(User).where(User.email == email).values(account_status="disabled")
            )

        assert client.get(path, headers=headers).status_code == 401
        assert (
            client.patch(path, headers=headers, json={"display_name": "Not accepted"}).status_code
            == 401
        )
        denied = client.post(f"{AUTH}/refresh", json={"refresh_token": pair.refresh_token})
        assert denied.status_code == 401
        assert denied.json()["error"]["code"] == "AUTH_REQUIRED"
        assert (
            client.post(f"{AUTH}/login", json={"email": email, "password": password}).status_code
            == 401
        )
        with Session(get_engine()) as session:
            assert (
                session.scalar(select(User.display_name).where(User.email == email))
                == "Test account"
            )


def test_logout_with_previously_rotated_token_revokes_current_token(
    account: tuple[str, str, str],
) -> None:
    email, password, _ = account
    with TestClient(app) as client:
        initial = _register_and_login(client, email, password)
        rotated = client.post(f"{AUTH}/refresh", json={"refresh_token": initial.refresh_token})
        assert rotated.status_code == 200
        current = TokenPair.model_validate(rotated.json())

        logout = client.post(f"{AUTH}/logout", json={"refresh_token": initial.refresh_token})
        assert logout.status_code == 204
        denied = client.post(f"{AUTH}/refresh", json={"refresh_token": current.refresh_token})
        assert denied.status_code == 401
        assert denied.json()["error"]["code"] == "AUTH_REQUIRED"
