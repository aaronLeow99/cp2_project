import os
from collections.abc import Iterator
from secrets import token_urlsafe
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy import delete, text
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key
from gatherx.main import app
from gatherx.modules.users.models import User, UsernameHistory

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated database and Redis",
    ),
]
ROOT = "/api/v1"
ME = f"{ROOT}/users/me"

Accounts = tuple[TestClient, list[dict[str, str]]]


@pytest.fixture
def accounts() -> Iterator[Accounts]:
    emails = [f"{uuid4().hex}@example.com" for _ in range(3)]
    secret = token_urlsafe(48)
    app.dependency_overrides[get_signing_key] = lambda: secret
    try:
        with TestClient(app) as client:
            headers = []
            for email in emails:
                data = {"email": email, "password": token_urlsafe(24)}
                registered = client.post(
                    f"{ROOT}/auth/register", json={**data, "display_name": "New User"}
                )
                assert registered.status_code == 202
                token = client.post(f"{ROOT}/auth/login", json=data)
                headers.append({"Authorization": f"Bearer {token.json()['access_token']}"})
            yield client, headers
    finally:
        app.dependency_overrides.pop(get_signing_key)
        with Session(get_engine()) as session, session.begin():
            session.execute(delete(User).where(User.email.in_(emails)))


def _region(level: str) -> str:
    with Session(get_engine()) as session:
        region: UUID = session.execute(
            text("SELECT id FROM regions WHERE level = :level ORDER BY code LIMIT 1"),
            {"level": level},
        ).scalar_one()
    return str(region)


def _name() -> str:
    return f"u_{uuid4().hex[:12]}"


def _error(response: Response) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


def test_new_profile_has_no_username_until_onboarding(accounts: Accounts) -> None:
    client, (owner, *_) = accounts
    profile = client.get(ME, headers=owner).json()
    assert (profile["username"], profile["bio"], profile["home_area_id"]) == (None, None, None)

    name = _name()
    area = _region("area")
    response = client.patch(
        ME, headers=owner, json={"username": f"  {name.upper()} ", "home_area_id": area}
    )
    assert response.status_code == 200
    assert response.json()["username"] == name  # trimmed and lowercased
    assert response.json()["home_area_id"] == area
    # Repeating the same name (a retried onboarding submit) is not a change.
    assert client.patch(ME, headers=owner, json={"username": name}).status_code == 200
    # A different name once one is set waits for T-W6.05.
    assert _error(client.patch(ME, headers=owner, json={"username": _name()})) == (
        422,
        "VALIDATION_FAILED",
    )
    assert client.get(ME, headers=owner).json()["username"] == name


def test_username_rules(accounts: Accounts) -> None:
    client, (owner, other, _) = accounts
    for invalid in ("ab", "a" * 21, "bad-name", "bad name", "名字", None):
        assert _error(client.patch(ME, headers=owner, json={"username": invalid})) == (
            422,
            "VALIDATION_FAILED",
        )
    taken = _name()
    assert client.patch(ME, headers=other, json={"username": taken}).status_code == 200
    for clash in (taken, taken.upper(), f" {taken} "):
        assert _error(client.patch(ME, headers=owner, json={"username": clash})) == (
            409,
            "USERNAME_TAKEN",
        )
    for reserved in ("admin", "Settings", "LOGIN", "gatherx", "verify_email"):
        response = client.patch(ME, headers=owner, json={"username": reserved})
        assert _error(response) == (409, "USERNAME_TAKEN")
        assert response.json()["error"]["message"] == "This username is not available"
    assert client.get(ME, headers=owner).json()["username"] is None


def test_former_usernames_stay_taken(accounts: Accounts) -> None:
    client, (owner, other, _) = accounts
    old = _name()
    other_id = UUID(client.get(ME, headers=other).json()["id"])
    with Session(get_engine()) as session, session.begin():
        session.add(UsernameHistory(old_username=old, user_id=other_id))
    assert _error(client.patch(ME, headers=owner, json={"username": old})) == (
        409,
        "USERNAME_TAKEN",
    )


def test_bio_and_home_area(accounts: Accounts) -> None:
    client, (owner, *_) = accounts
    response = client.patch(ME, headers=owner, json={"bio": "  Futsal on Fridays  "})
    assert response.json()["bio"] == "Futsal on Fridays"
    assert client.patch(ME, headers=owner, json={"bio": "x" * 161}).status_code == 422
    assert client.patch(ME, headers=owner, json={"bio": ""}).json()["bio"] is None

    for not_an_area in (_region("state"), _region("country"), str(uuid4())):
        assert _error(client.patch(ME, headers=owner, json={"home_area_id": not_an_area})) == (
            422,
            "VALIDATION_FAILED",
        )
    area = _region("area")
    assert client.patch(ME, headers=owner, json={"home_area_id": area}).status_code == 200
    cleared = client.patch(ME, headers=owner, json={"home_area_id": None})
    assert cleared.json()["home_area_id"] is None


def test_android_profile_patch_is_unchanged(accounts: Accounts) -> None:
    """The frozen app sends only display_name and home_point and needs no username."""
    client, (owner, *_) = accounts
    response = client.patch(
        ME,
        headers=owner,
        json={"display_name": "Android", "home_point": {"latitude": 3.1, "longitude": 101.6}},
    )
    assert response.status_code == 200
    assert response.json()["display_name"] == "Android"
    assert response.json()["username"] is None
