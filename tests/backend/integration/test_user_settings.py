import os
from collections.abc import Iterator
from secrets import token_urlsafe
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key
from gatherx.main import app
from gatherx.modules.users.models import User

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated database and Redis",
    ),
]
SETTINGS = "/api/v1/users/me/settings"

Accounts = tuple[TestClient, list[dict[str, str]]]


@pytest.fixture
def accounts() -> Iterator[Accounts]:
    emails = [f"{uuid4().hex}@example.com" for _ in range(2)]
    secret = token_urlsafe(48)
    app.dependency_overrides[get_signing_key] = lambda: secret
    try:
        with TestClient(app) as client:
            headers = []
            for email in emails:
                data = {"email": email, "password": token_urlsafe(24)}
                registered = client.post(
                    "/api/v1/auth/register", json={**data, "display_name": "New User"}
                )
                assert registered.status_code == 202
                token = client.post("/api/v1/auth/login", json=data)
                headers.append({"Authorization": f"Bearer {token.json()['access_token']}"})
            yield client, headers
    finally:
        app.dependency_overrides.pop(get_signing_key)
        with Session(get_engine()) as session, session.begin():
            session.execute(delete(User).where(User.email.in_(emails)))


def test_settings_without_a_row_follow_the_browser(accounts: Accounts) -> None:
    client, (owner, _) = accounts
    response = client.get(SETTINGS, headers=owner)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "browse_region_id": None,
        "locale": None,
        "theme": "system",
        "email_notifications": True,
        "push_notifications": True,
        "extra_reminder_offsets": [],
        "profile_visibility": "everyone",
    }


def test_patch_creates_the_row_then_changes_only_the_fields_sent(
    accounts: Accounts,
) -> None:
    client, (owner, other) = accounts
    first = client.patch(SETTINGS, headers=owner, json={"theme": "dark", "locale": "zh-CN"})
    assert first.status_code == 200
    assert first.json() == {
        "locale": "zh-CN",
        "theme": "dark",
        "browse_region_id": None,
        "email_notifications": True,
        "push_notifications": True,
        "extra_reminder_offsets": [],
        "profile_visibility": "everyone",
    }

    second = client.patch(SETTINGS, headers=owner, json={"locale": "ms"})
    assert second.json() == {
        "browse_region_id": None,
        "locale": "ms",
        "theme": "dark",
        "email_notifications": True,
        "push_notifications": True,
        "extra_reminder_offsets": [],
        "profile_visibility": "everyone",
    }
    assert client.get(SETTINGS, headers=owner).json() == {
        "browse_region_id": None,
        "locale": "ms",
        "theme": "dark",
        "email_notifications": True,
        "push_notifications": True,
        "extra_reminder_offsets": [],
        "profile_visibility": "everyone",
    }
    # Another user's settings are untouched.
    assert client.get(SETTINGS, headers=other).json() == {
        "browse_region_id": None,
        "locale": None,
        "theme": "system",
        "email_notifications": True,
        "push_notifications": True,
        "extra_reminder_offsets": [],
        "profile_visibility": "everyone",
    }


def test_a_first_write_without_a_locale_stores_the_column_default(
    accounts: Accounts,
) -> None:
    # The web always sends the language shown with its first write (owner, T-W1.07 Q3).
    client, (owner, _) = accounts
    response = client.patch(SETTINGS, headers=owner, json={"theme": "light"})
    assert response.json() == {
        "locale": "en",
        "theme": "light",
        "browse_region_id": None,
        "email_notifications": True,
        "push_notifications": True,
        "extra_reminder_offsets": [],
        "profile_visibility": "everyone",
    }


def test_an_empty_patch_creates_the_defaults(accounts: Accounts) -> None:
    client, (owner, _) = accounts
    assert client.patch(SETTINGS, headers=owner, json={}).json() == {
        "locale": "en",
        "theme": "system",
        "browse_region_id": None,
        "email_notifications": True,
        "push_notifications": True,
        "extra_reminder_offsets": [],
        "profile_visibility": "everyone",
    }
    # The row now exists, so the browser language no longer applies.
    assert client.get(SETTINGS, headers=owner).json()["locale"] == "en"


@pytest.mark.parametrize(
    "body",
    [
        {"theme": "sepia"},
        {"locale": "zh"},
        {"locale": "fr"},
        {"theme": None},
        {"locale": None},
        {"email_notifications": None},
        {"email_notifications": "maybe"},
        {"push_notifications": None},
        {"push_notifications": "maybe"},
        {"profile_visibility": "friends"},
        {"profile_visibility": None},
    ],
)
def test_invalid_settings_are_rejected(accounts: Accounts, body: dict[str, object]) -> None:
    client, (owner, _) = accounts
    response = client.patch(SETTINGS, headers=owner, json=body)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_FAILED"
    assert client.get(SETTINGS, headers=owner).json() == {
        "browse_region_id": None,
        "locale": None,
        "theme": "system",
        "email_notifications": True,
        "push_notifications": True,
        "extra_reminder_offsets": [],
        "profile_visibility": "everyone",
    }


def test_settings_need_a_signed_in_user(accounts: Accounts) -> None:
    client, _ = accounts
    assert client.get(SETTINGS).status_code == 401
    assert client.patch(SETTINGS, json={"theme": "dark"}).status_code == 401
