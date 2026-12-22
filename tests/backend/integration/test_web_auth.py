import os
from secrets import token_urlsafe
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine
from gatherx.core.web_session import (
    ACCESS_COOKIE,
    CLIENT_HEADER,
    CSRF_COOKIE,
    CSRF_HEADER,
    REFRESH_COOKIE,
)
from gatherx.main import app
from gatherx.modules.users.models import User

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated database and Redis",
    ),
]
ORIGIN = "https://gatherx.test"
AUTH = "/api/v1/auth"
PROFILE = "/api/v1/users/me"


def _headers(client: TestClient, origin: str = ORIGIN) -> dict[str, str]:
    return {CLIENT_HEADER: "web", "Origin": origin, CSRF_HEADER: client.cookies[CSRF_COOKIE]}


def test_web_cookie_session_rejects_csrf_and_rotates_tokens(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("WEB_ORIGIN", ORIGIN)
    monkeypatch.setenv("JWT_SECRET", token_urlsafe(48))
    get_settings.cache_clear()
    email = f"{uuid4().hex}@example.com"
    credentials = {"email": email, "password": token_urlsafe(24)}
    registration = {**credentials, "display_name": "Web Tester"}
    try:
        with TestClient(app, base_url=ORIGIN) as client:
            assert client.get(f"{AUTH}/csrf").status_code == 403
            assert (
                client.get(
                    f"{AUTH}/csrf", headers={CLIENT_HEADER: "web", "Origin": "https://evil.test"}
                ).status_code
                == 403
            )
            assert client.get(f"{AUTH}/csrf", headers={CLIENT_HEADER: "web"}).status_code == 204
            assert (
                client.post(
                    f"{AUTH}/register",
                    json=registration,
                    headers={
                        CLIENT_HEADER: "web",
                        "Origin": ORIGIN,
                    },
                ).status_code
                == 403
            )
            assert (
                client.post(
                    f"{AUTH}/register", json=registration, headers=_headers(client)
                ).status_code
                == 202
            )

            for bad_origin in ("https://evil.test", "null"):
                assert (
                    client.post(
                        f"{AUTH}/login", json=credentials, headers=_headers(client, bad_origin)
                    ).status_code
                    == 403
                )
            wrong = _headers(client)
            wrong[CSRF_HEADER] = "forged"
            assert client.post(f"{AUTH}/login", json=credentials, headers=wrong).status_code == 403
            old_csrf = client.cookies[CSRF_COOKIE]
            auth = client.post(f"{AUTH}/login", json=credentials, headers=_headers(client))
            assert auth.status_code == 204 and auth.content == b""
            cookies = {
                cookie.split("=", 1)[0]: cookie for cookie in auth.headers.get_list("set-cookie")
            }
            for name in (ACCESS_COOKIE, REFRESH_COOKIE, CSRF_COOKIE):
                assert "Secure" in cookies[name] and "SameSite=lax" in cookies[name]
                assert "Path=/" in cookies[name] and "Domain=" not in cookies[name]
            assert "HttpOnly" in cookies[ACCESS_COOKIE] and "HttpOnly" in cookies[REFRESH_COOKIE]
            assert "HttpOnly" not in cookies[CSRF_COOKIE]
            assert client.get(PROFILE).json()["email"] == email
            assert client.patch(PROFILE, json={"display_name": "Updated"}).status_code == 403
            assert (
                client.patch(
                    PROFILE, json={"display_name": "Updated"}, headers=_headers(client)
                ).status_code
                == 200
            )

            grant = client.post(
                "/api/v1/consents",
                json={"consent_type": "terms", "consent_version": "v1"},
                headers=_headers(client),
            )
            assert grant.status_code == 201
            consent = grant.json()
            without_origin = _headers(client)
            without_origin.pop("Origin")
            rejected = client.delete(f"/api/v1/consents/{consent['id']}", headers=without_origin)
            assert rejected.status_code == 403
            foreign_origin = client.put(
                f"{PROFILE}/interests",
                json=[{"category_id": "6a1f6a4b-f2aa-4712-8d23-d405e03c7266", "self_skill": 3}],
                headers=_headers(client, "https://other.test"),
            )
            assert foreign_origin.status_code == 403
            profile = client.get(PROFILE).json()
            assert profile["consents"] == [consent]
            assert profile["interests"] == []

            client.cookies.delete(ACCESS_COOKIE)
            assert client.get(PROFILE).status_code == 401
            previous_refresh = client.cookies[REFRESH_COOKIE]
            stale = {**_headers(client), CSRF_HEADER: old_csrf}
            assert client.post(f"{AUTH}/refresh", headers=stale).status_code == 403
            assert client.cookies[REFRESH_COOKIE] == previous_refresh
            assert client.post(f"{AUTH}/refresh", headers=_headers(client)).status_code == 204
            assert client.cookies[REFRESH_COOKIE] != previous_refresh
            assert client.get(PROFILE).json()["display_name"] == "Updated"

            assert client.post(f"{AUTH}/logout", headers={CLIENT_HEADER: "web"}).status_code == 403
            assert client.post(f"{AUTH}/logout", headers=_headers(client)).status_code == 204
            assert all(
                name not in client.cookies for name in (ACCESS_COOKIE, REFRESH_COOKIE, CSRF_COOKIE)
            )
            assert client.get(PROFILE).status_code == 401
    finally:
        get_settings.cache_clear()
        with Session(get_engine()) as session, session.begin():
            session.execute(delete(User).where(User.email == email))
