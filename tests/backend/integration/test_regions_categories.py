import os
import re
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.main import app
from gatherx.modules.activities.models import Activity, Venue
from gatherx.modules.regions.models import Region
from gatherx.modules.users.models import User

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated PostgreSQL database",
    ),
]
# Migration 0036 (ADR 0026): the pilot categories and their fixed ids.
PILOT_CATEGORIES = {
    "sports": "6a1f6a4b-f2aa-4712-8d23-d405e03c7266",
    "tabletop-games": "3a1bae8a-1a2d-4098-93e9-a24e0de77ed6",
}
# The twelve in API order, and whether each asks for the participant's level (ui-spec 7.3).
ASKS_LEVEL = {
    "sports": True,
    "tabletop-games": True,
    "video-games": True,
    "outdoor-adventure": True,
    "fitness-wellness": True,
    "music-performance": True,
    "arts-crafts": True,
    "food-drink": False,
    "learning-workshops": True,
    "social-meetups": False,
    "volunteering": False,
    "culture-trips": False,
}
START = datetime.now(UTC) + timedelta(days=38)


def _area(session: Session, code: str) -> UUID:
    return session.scalars(select(Region.id).where(Region.code == code)).one()


@pytest.mark.parametrize(("include_empty", "state_count"), [(None, 2), ("false", 2), ("true", 16)])
def test_regions_are_public_seeded_and_hide_centroids(
    include_empty: str | None, state_count: int
) -> None:
    params = {} if include_empty is None else {"include_empty": include_empty}
    response = TestClient(app).get("/api/v1/regions", params=params)

    assert response.status_code == 200
    assert response.headers["cache-control"] == "public, max-age=3600"
    items = response.json()["items"]
    by_id = {item["id"]: item for item in items}
    levels = [item["level"] for item in items]
    assert (levels.count("country"), levels.count("state"), levels.count("area")) == (
        1,
        state_count,
        36,
    )
    assert len({item["code"] for item in items}) == len(items)
    assert all("centroid" not in item for item in items)
    for item in items:
        if item["level"] == "area":
            assert by_id[item["parent_id"]]["level"] == "state"
            assert item["code"].startswith(by_id[item["parent_id"]]["code"] + "-")
    codes = {item["code"] for item in items}
    assert {"my-kl-bangsar", "my-sgr-petaling-jaya"} <= codes
    if include_empty == "true":
        assert {"my-sbh", "my-pjy", "my-lbn"} <= codes
    else:
        assert {item["name"] for item in items if item["level"] == "state"} == {
            "Kuala Lumpur",
            "Selangor",
        }
    assert all(
        by_id[item["parent_id"]]["code"] == "my" for item in items if item["level"] == "state"
    )


def test_regions_reject_an_invalid_include_empty() -> None:
    response = TestClient(app).get("/api/v1/regions", params={"include_empty": "invalid"})

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_FAILED"


def test_categories_are_the_twelve_broad_ones_public_and_ordered() -> None:
    response = TestClient(app).get("/api/v1/categories")

    assert response.status_code == 200
    assert response.headers["cache-control"] == "public, max-age=3600"
    items = response.json()["items"]
    assert len(items) == 12
    assert [item["sort_order"] for item in items] == sorted(item["sort_order"] for item in items)
    assert {item["code"]: item["id"] for item in items if item["is_pilot"]} == PILOT_CATEGORIES
    assert all(re.fullmatch(r"[a-z]+(-[a-z]+)*", item["code"]) for item in items)
    assert {item["code"]: item["asks_level"] for item in items} == ASKS_LEVEL
    assert [item["code"] for item in items] == list(ASKS_LEVEL)
    assert [item["code"] for item in items if item["is_outdoor"]] == ["outdoor-adventure"]
    assert {"cover_color_key", "is_team_based"}.isdisjoint(items[0])


def test_venue_area_is_required_location_optional_and_names_unique_per_creator_area(
    organiser: tuple[TestClient, dict[str, str], UUID],
) -> None:
    creator = organiser[2]
    with Session(get_engine()) as session:
        bangsar = _area(session, "my-kl-bangsar")
        klang = _area(session, "my-sgr-klang")
        name = f"Court {uuid4()}"

        with pytest.raises(IntegrityError), session.begin_nested():
            session.add(Venue(id=uuid4(), name="No area", address="Test", location=None))
            session.flush()

        session.add(
            Venue(
                id=uuid4(),
                created_by=creator,
                name=name,
                address="Test",
                area_id=bangsar,
            )
        )
        session.add(Venue(id=uuid4(), created_by=creator, name=name, address="Test", area_id=klang))
        session.flush()
        with pytest.raises(IntegrityError) as error, session.begin_nested():
            session.add(
                Venue(
                    id=uuid4(),
                    created_by=creator,
                    name=name.upper(),
                    address="Test",
                    area_id=bangsar,
                )
            )
            session.flush()
        assert "uq_venues_creator_area_name" in str(error.value)
        session.rollback()


@pytest.fixture
def organiser() -> Iterator[tuple[TestClient, dict[str, str], UUID]]:
    key = token_urlsafe(48)
    user_id = uuid4()
    with Session(get_engine()) as session, session.begin():
        session.add(
            User(
                id=user_id,
                email=f"{user_id}@example.com",
                password_hash="fixture",
                display_name="Region test organiser",
                email_verified_at=datetime.now(UTC),  # as backfilled by migration 0012
            )
        )
    app.dependency_overrides[get_signing_key] = lambda: key
    headers = {"Authorization": f"Bearer {issue_access_token(user_id, key, datetime.now(UTC))}"}
    try:
        with TestClient(app) as client:
            yield client, headers, user_id
    finally:
        app.dependency_overrides.pop(get_signing_key)
        with Session(get_engine()) as session, session.begin():
            venues = select(Activity.venue_id).where(Activity.organiser_id == user_id)
            venue_ids = list(session.scalars(venues))
            session.execute(delete(Activity).where(Activity.organiser_id == user_id))
            session.execute(delete(Venue).where(Venue.id.in_(venue_ids)))
            session.execute(delete(User).where(User.id == user_id))


def test_api_venue_gets_nearest_area_and_reuses_same_name_in_area(
    organiser: tuple[TestClient, dict[str, str], UUID],
) -> None:
    client, headers, _ = organiser
    name = f"PJ hall {uuid4()}"

    def draft(venue_name: str) -> dict[str, object]:
        return {
            "category_id": PILOT_CATEGORIES["sports"],
            "title": "Morning badminton",
            "starts_at": START.isoformat(),
            "ends_at": (START + timedelta(hours=2)).isoformat(),
            "min_players": 2,
            "max_players": 4,
            "venue": {
                "name": venue_name,
                "address": "Jalan Test, Petaling Jaya",
                "latitude": 3.1080,
                "longitude": 101.6070,
            },
        }

    created = client.post("/api/v1/activities", headers=headers, json=draft(name))
    assert created.status_code == 201, created.text
    with Session(get_engine()) as session:
        venue = session.get_one(Venue, UUID(created.json()["venue"]["id"]))
        assert venue.area_id == _area(session, "my-sgr-petaling-jaya")

    # Android path: inline venue with a name already used in the area (any case) reuses it.
    again = client.post("/api/v1/activities", headers=headers, json=draft(name.lower()))
    assert again.status_code == 201, again.text
    assert again.json()["venue"]["id"] == created.json()["venue"]["id"]
    assert again.json()["venue"]["name"] == name
    with Session(get_engine()) as session:
        same_name = select(Venue.id).where(Venue.name.ilike(name))
        assert len(session.scalars(same_name).all()) == 1
