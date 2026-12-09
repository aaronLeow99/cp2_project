import os
from collections.abc import Iterator
from secrets import token_urlsafe
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key
from gatherx.main import app
from gatherx.modules.users.models import User, UserRole

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated database and Redis",
    ),
]
ROOT = "/api/v1"
FUTSAL = "498d10d3-df01-4dec-a2bc-2c181696f57c"


@pytest.fixture
def accounts() -> Iterator[tuple[TestClient, dict[str, str], dict[str, str]]]:
    emails = [f"{uuid4().hex}@example.com" for _ in range(2)]
    secret = token_urlsafe(48)
    app.dependency_overrides[get_signing_key] = lambda: secret
    try:
        with TestClient(app) as client:
            headers = []
            for email in emails:
                data = {"email": email, "password": token_urlsafe(24)}
                assert (
                    client.post(
                        f"{ROOT}/auth/register", json={**data, "display_name": "New User"}
                    ).status_code
                    == 202
                )
                token = client.post(f"{ROOT}/auth/login", json=data)
                assert token.status_code == 200
                headers.append({"Authorization": f"Bearer {token.json()['access_token']}"})
            yield client, headers[0], headers[1]
    finally:
        app.dependency_overrides.pop(get_signing_key)
        with Session(get_engine()) as session, session.begin():
            session.execute(delete(User).where(User.email.in_(emails)))


def test_profile_ownership_roles_and_location(
    accounts: tuple[TestClient, dict[str, str], dict[str, str]],
) -> None:
    client, owner, other = accounts
    endpoint = f"{ROOT}/users/me"
    assert client.get(endpoint).status_code == 401
    assert client.get(endpoint, headers={"Authorization": "Bearer invalid"}).status_code == 401
    original = client.get(endpoint, headers=owner).json()
    other_profile = client.get(endpoint, headers=other).json()
    assert original["id"] != other_profile["id"]
    assert original["roles"] == ["participant"]
    assert "password_hash" not in original
    assert client.patch(endpoint, headers=owner, json={"roles": ["admin"]}).status_code == 422
    assert (
        client.patch(endpoint, headers=owner, json={"id": other_profile["id"]}).status_code == 422
    )

    with Session(get_engine()) as session, session.begin():
        session.add(UserRole(user_id=UUID(original["id"]), role="organiser"))

    modified = client.patch(
        endpoint,
        headers=owner,
        json={
            "display_name": "Updated",
            "home_point": {"latitude": 3.139003, "longitude": 101.686855},
        },
    )
    assert modified.status_code == 200
    assert modified.json()["home_point"] == {"latitude": 3.14, "longitude": 101.69}
    assert modified.json()["roles"] == ["organiser", "participant"]
    assert client.get(endpoint, headers=other).json() == other_profile
    cleared = client.patch(endpoint, headers=owner, json={"home_point": None})
    assert cleared.json()["home_point"] is None
    assert cleared.json()["display_name"] == "Updated"


def test_replace_interests_validates_and_rolls_back(
    accounts: tuple[TestClient, dict[str, str], dict[str, str]],
) -> None:
    client, owner, other = accounts
    path = f"{ROOT}/users/me/interests"
    valid = [{"category_id": FUTSAL, "self_skill": 5}]
    assert client.put(path, headers=owner, json=valid).json() == valid
    for invalid in (
        valid + valid,
        [{"category_id": FUTSAL, "self_skill": 6}],
        [{"category_id": str(uuid4()), "self_skill": 1}],
    ):
        response = client.put(path, headers=owner, json=invalid)
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "VALIDATION_FAILED"
        assert client.get(f"{ROOT}/users/me", headers=owner).json()["interests"] == valid
    assert client.get(f"{ROOT}/users/me", headers=other).json()["interests"] == []
    assert client.put(path, headers=owner, json=[]).json() == []
    assert client.get(f"{ROOT}/users/me", headers=owner).json()["interests"] == []


def test_consent_is_versioned_and_only_owner_can_withdraw(
    accounts: tuple[TestClient, dict[str, str], dict[str, str]],
) -> None:
    client, owner, other = accounts
    url = f"{ROOT}/consents"
    research = {"consent_type": "research", "consent_version": "v1"}
    terms = {"consent_type": "terms", "consent_version": "v1"}
    result = client.post(url, headers=owner, json=research)
    assert result.status_code == 201
    record = result.json()
    same = client.post(url, headers=owner, json=research)
    assert same.json()["id"] == record["id"]
    terms_record = client.post(url, headers=owner, json=terms).json()
    assert terms_record["id"] != record["id"]
    target = f"{url}/{record['id']}"
    administrator = client.get(f"{ROOT}/users/me", headers=other).json()
    with Session(get_engine()) as session, session.begin():
        session.add(UserRole(user_id=UUID(administrator["id"]), role="admin"))
    assert "admin" in client.get(f"{ROOT}/users/me", headers=other).json()["roles"]
    assert client.get(f"{ROOT}/users/me", headers=other).json()["consents"] == []
    missing = client.delete(f"{url}/{uuid4()}", headers=owner)
    forbidden = client.delete(target, headers=other)
    assert missing.status_code == forbidden.status_code == 404
    assert missing.json()["error"]["message"] == forbidden.json()["error"]["message"]
    assert record in client.get(f"{ROOT}/users/me", headers=owner).json()["consents"]
    assert client.delete(target, headers=owner).status_code == 204
    assert client.delete(target, headers=owner).status_code == 204
    assert client.get(f"{ROOT}/users/me", headers=owner).json()["consents"] == [terms_record]
    new_record = client.post(url, headers=owner, json=research).json()
    assert new_record["id"] != record["id"]
