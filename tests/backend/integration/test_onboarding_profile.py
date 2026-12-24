import os
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy import delete, text, update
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
    # A different name once one is set is a change, which has its own endpoint: a late onboarding
    # submit from another device must not rename the account.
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


def _change(client: TestClient, headers: dict[str, str], name: object) -> Response:
    response: Response = client.put(f"{ME}/username", headers=headers, json={"username": name})
    return response


def _changed_days_ago(client: TestClient, headers: dict[str, str], days: float) -> None:
    """Move this account's last username change into the past."""
    user_id = UUID(client.get(ME, headers=headers).json()["id"])
    with Session(get_engine()) as session, session.begin():
        session.execute(
            update(User)
            .where(User.id == user_id)
            .values(username_changed_at=datetime.now(UTC) - timedelta(days=days))
        )


def test_username_changes_once_every_30_days(accounts: Accounts) -> None:
    client, (owner, *_) = accounts
    first, second, third = _name(), _name(), _name()
    onboarded = client.patch(ME, headers=owner, json={"username": first}).json()
    assert onboarded["username_changeable_at"] is None  # choosing the first name is not a change

    changed = _change(client, owner, f" {second.upper()} ")
    assert changed.status_code == 200
    assert changed.json()["username"] == second
    again_at = datetime.fromisoformat(changed.json()["username_changeable_at"])
    assert abs(again_at - datetime.now(UTC) - timedelta(days=30)) < timedelta(minutes=1)

    # The same name in other letters is no change; any other name waits.
    assert _change(client, owner, second.upper()).status_code == 200
    for name in (third, first, "admin"):
        assert _error(_change(client, owner, name)) == (409, "USERNAME_CHANGE_TOO_SOON")
    _changed_days_ago(client, owner, 29.99)
    assert _error(_change(client, owner, third)) == (409, "USERNAME_CHANGE_TOO_SOON")
    _changed_days_ago(client, owner, 30)
    assert client.get(ME, headers=owner).json()["username_changeable_at"] is None
    assert _change(client, owner, third).json()["username"] == third


def test_a_changed_username_follows_the_same_rules_as_the_first(accounts: Accounts) -> None:
    client, (owner, other, _) = accounts
    mine, taken = _name(), _name()
    client.patch(ME, headers=owner, json={"username": mine})
    client.patch(ME, headers=other, json={"username": taken})
    for invalid in ("ab", "a" * 21, "bad-name", "名字", None):
        assert _error(_change(client, owner, invalid)) == (422, "VALIDATION_FAILED")
    for clash in (taken, taken.upper(), "Settings", "admin"):
        assert _error(_change(client, owner, clash)) == (409, "USERNAME_TAKEN")
    assert client.put(f"{ME}/username", json={"username": _name()}).status_code == 401
    # A refused change does not use up the 30 days.
    profile = client.get(ME, headers=owner).json()
    assert (profile["username"], profile["username_changeable_at"]) == (mine, None)


def test_a_username_given_up_is_kept_for_good_for_its_owner(accounts: Accounts) -> None:
    client, (owner, other, newcomer) = accounts
    old, new = _name(), _name()
    client.patch(ME, headers=owner, json={"username": old})
    client.patch(ME, headers=other, json={"username": _name()})
    assert _change(client, owner, new).status_code == 200
    with Session(get_engine()) as session, session.begin():
        session.execute(
            update(UsernameHistory)
            .where(UsernameHistory.old_username == old)
            .values(changed_at=datetime.now(UTC) - timedelta(days=3650))
        )
    # Ten years later it is still refused, to an account changing its name and to a new one.
    assert _error(_change(client, other, old.upper())) == (409, "USERNAME_TAKEN")
    assert _error(client.patch(ME, headers=newcomer, json={"username": old})) == (
        409,
        "USERNAME_TAKEN",
    )

    _changed_days_ago(client, owner, 30)
    assert _change(client, owner, old).json()["username"] == old
    assert _error(_change(client, other, new)) == (409, "USERNAME_TAKEN")
    # Leaving the first name a second time reserves it again.
    _changed_days_ago(client, owner, 30)
    assert _change(client, owner, _name()).status_code == 200
    for name in (old, new):
        assert _error(_change(client, other, name)) == (409, "USERNAME_TAKEN")


def test_profile_location_is_optional_and_any_region(accounts: Accounts) -> None:
    client, (owner, *_) = accounts
    assert client.get(ME, headers=owner).json()["profile_location_id"] is None
    home = _region("area")
    client.patch(ME, headers=owner, json={"home_area_id": home})
    for level in ("area", "state", "country"):
        region = _region(level)
        response = client.patch(ME, headers=owner, json={"profile_location_id": region})
        assert response.status_code == 200
        assert response.json()["profile_location_id"] == region
    # A region from the list only, never a point (INV-16).
    for invalid in (str(uuid4()), "Petaling Jaya", {"latitude": 3.1, "longitude": 101.6}):
        refused = client.patch(ME, headers=owner, json={"profile_location_id": invalid})
        assert _error(refused) == (422, "VALIDATION_FAILED")
    cleared = client.patch(ME, headers=owner, json={"profile_location_id": None}).json()
    assert (cleared["profile_location_id"], cleared["home_area_id"]) == (None, home)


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
