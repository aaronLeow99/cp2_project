import os
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from secrets import token_urlsafe
from threading import Barrier
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import Connection, delete, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key
from gatherx.main import app
from gatherx.modules.activities import service
from gatherx.modules.users.models import User, UserCategoryPref
from gatherx.modules.users.schemas import CategoryPrefs

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated database and Redis",
    ),
]
ROOT = "/api/v1"
PREFS = f"{ROOT}/users/me/category-prefs"
SELECTION = f"{ROOT}/users/me/categories"

Accounts = tuple[TestClient, list[dict[str, str]], list[UUID]]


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
                    f"{ROOT}/auth/register", json={**data, "display_name": "Pins"}
                )
                assert registered.status_code == 202
                token = client.post(f"{ROOT}/auth/login", json=data)
                headers.append({"Authorization": f"Bearer {token.json()['access_token']}"})
            with Session(get_engine()) as session:
                ids = [
                    session.scalars(select(User.id).where(User.email == email)).one()
                    for email in emails
                ]
            yield client, headers, ids
    finally:
        app.dependency_overrides.pop(get_signing_key)
        with Session(get_engine()) as session, session.begin():
            session.execute(delete(User).where(User.email.in_(emails)))


def _categories(count: int) -> list[str]:
    with Session(get_engine()) as session:
        rows = session.execute(
            text("SELECT id FROM categories ORDER BY sort_order, code LIMIT :n"), {"n": count}
        ).scalars()
        return [str(row) for row in rows]


def _stored(user_id: UUID) -> list[tuple[str, int]]:
    with Session(get_engine()) as session:
        rows = session.execute(
            select(UserCategoryPref.category_id, UserCategoryPref.position)
            .where(UserCategoryPref.user_id == user_id)
            .order_by(UserCategoryPref.position)
        ).tuples()
        return [(str(category), position) for category, position in rows]


def test_put_stores_the_order_and_replaces_previous_pins(accounts: Accounts) -> None:
    client, (owner, other), (owner_id, other_id) = accounts
    a, b, c, d = _categories(4)

    first = client.put(PREFS, headers=owner, json={"category_ids": [c, a, b]})
    assert first.status_code == 200
    assert first.json() == {"category_ids": [c, a, b]}
    assert _stored(owner_id) == [(c, 1), (a, 2), (b, 3)]

    second = client.put(PREFS, headers=owner, json={"category_ids": [d]})
    assert second.json() == {"category_ids": [d]}
    assert _stored(owner_id) == [(d, 1)]
    assert _stored(other_id) == []


def test_put_rejects_bad_lists_and_keeps_the_stored_pins(accounts: Accounts) -> None:
    client, (owner, _), (owner_id, _) = accounts
    a, b, c, d = _categories(4)
    assert client.put(PREFS, headers=owner, json={"category_ids": [a, b]}).status_code == 200

    bodies: list[dict[str, object]] = [
        {"category_ids": []},
        {"category_ids": [a, b, c, d]},
        {"category_ids": [a, a]},
        {"category_ids": [a, str(uuid4())]},
        {"category_ids": ["not-a-uuid"]},
        {"category_ids": [a], "extra": True},
    ]
    for body in bodies:
        response = client.put(PREFS, headers=owner, json=body)
        assert response.status_code == 422, body
        assert response.json()["error"]["code"] == "VALIDATION_FAILED"
    assert _stored(owner_id) == [(a, 1), (b, 2)]
    assert client.put(PREFS, json={"category_ids": [a]}).status_code == 401


@pytest.fixture
def retired_category() -> Iterator[str]:
    """A category that is no longer active (categories.is_active false)."""
    category_id = uuid4()
    with Session(get_engine()) as session, session.begin():
        session.execute(
            text(
                "INSERT INTO categories (id, code, name, is_team_based, is_outdoor, sort_order,"
                " is_active) VALUES (:id, :code, 'Retired', false, false, 999, false)"
            ),
            {"id": category_id, "code": f"retired-{category_id.hex[:8]}"},
        )
    try:
        yield str(category_id)
    finally:
        with Session(get_engine()) as session, session.begin():
            session.execute(
                text("DELETE FROM user_category_prefs WHERE category_id = :id"), {"id": category_id}
            )
            session.execute(text("DELETE FROM categories WHERE id = :id"), {"id": category_id})


def test_put_rejects_an_inactive_category_and_keeps_the_stored_pins(
    accounts: Accounts, retired_category: str
) -> None:
    client, (owner, _), (owner_id, _) = accounts
    a, b = _categories(2)
    assert client.put(PREFS, headers=owner, json={"category_ids": [a, b]}).status_code == 200

    for ids in ([retired_category], [a, retired_category], [retired_category, b]):
        response = client.put(PREFS, headers=owner, json={"category_ids": ids})
        assert response.status_code == 422, ids
        error = response.json()["error"]
        assert error["code"] == "VALIDATION_FAILED"
        assert error["message"] == "Pin one to three distinct, active categories"
    assert _stored(owner_id) == [(a, 1), (b, 2)]


def test_interest_changes_keep_explicit_pins(accounts: Accounts) -> None:
    client, (owner, _), (owner_id, _) = accounts
    a, b, c = _categories(3)
    assert client.put(PREFS, headers=owner, json={"category_ids": [b]}).status_code == 200

    interests = [{"category_id": a, "self_skill": 2}, {"category_id": c, "self_skill": 4}]
    response = client.put(f"{ROOT}/users/me/interests", headers=owner, json=interests)
    assert response.status_code == 200
    assert _stored(owner_id) == [(b, 1)]


def test_concurrent_replacements_leave_one_complete_list(accounts: Accounts) -> None:
    _, _, (owner_id, _) = accounts
    categories = [UUID(id_) for id_ in _categories(4)]
    lists = [categories[i : i + 3] for i in (0, 1)] * 4
    barrier = Barrier(len(lists))

    def replace(ids: list[UUID]) -> list[UUID]:
        barrier.wait()
        with Session(get_engine()) as session:
            return service.set_category_prefs(
                session, owner_id, CategoryPrefs(category_ids=ids)
            ).category_ids

    with ThreadPoolExecutor(len(lists)) as pool:
        results = list(pool.map(replace, lists))
    assert results == lists
    stored = [UUID(category) for category, _ in _stored(owner_id)]
    assert stored in lists[:2]
    assert [position for _, position in _stored(owner_id)] == [1, 2, 3]


def test_0015_upgrades_from_empty_and_downgrades(scratch: tuple[Connection, Config]) -> None:
    conn, config = scratch
    command.upgrade(config, "0015_category_prefs")
    conn.commit()
    user, category = uuid4(), conn.execute(text("SELECT id FROM categories LIMIT 1")).scalar_one()
    conn.execute(
        text("""
        INSERT INTO users (id, email, password_hash, display_name)
        VALUES (:id, 'pins@example.com', 'x', 'Pins')
    """),
        {"id": user},
    )
    insert = text(
        "INSERT INTO user_category_prefs (user_id, category_id, position) VALUES (:u, :c, :p)"
    )
    conn.execute(insert, {"u": user, "c": category, "p": 1})
    conn.commit()
    for params in ({"c": category, "p": 2}, {"c": uuid4(), "p": 2}):
        with pytest.raises(IntegrityError):
            conn.execute(insert, {"u": user, **params})
        conn.rollback()
    other = conn.execute(
        text("SELECT id FROM categories WHERE id <> :c LIMIT 1"), {"c": category}
    ).scalar_one()
    for position in (0, 4, 1):
        with pytest.raises(IntegrityError):
            conn.execute(insert, {"u": user, "c": other, "p": position})
        conn.rollback()

    conn.execute(text("DELETE FROM users WHERE id = :id"), {"id": user})
    assert conn.execute(text("SELECT count(*) FROM user_category_prefs")).scalar_one() == 0
    conn.commit()

    command.downgrade(config, "0014_activity_slug_search")
    conn.commit()
    assert conn.execute(text("SELECT to_regclass('user_category_prefs')")).scalar_one() is None
    command.upgrade(config, "head")
    conn.commit()


def _code_ids(*codes: str) -> list[str]:
    with Session(get_engine()) as session:
        rows = session.execute(
            text("SELECT code, id FROM categories WHERE code = ANY(:codes)"), {"codes": list(codes)}
        ).tuples()
        found = {code: str(id_) for code, id_ in rows}
    return [found[code] for code in codes]


def test_get_returns_the_pins_in_effect(accounts: Accounts) -> None:
    client, (owner, other), _ = accounts
    assert client.get(PREFS, headers=owner).json() == {"category_ids": [], "is_default": True}

    mahjong, board_games, basketball, futsal = _code_ids(
        "mahjong", "board-games", "basketball", "futsal"
    )
    interests = [
        {"category_id": category, "self_skill": 3}
        for category in (mahjong, board_games, basketball, futsal)
    ]
    response = client.put(f"{ROOT}/users/me/interests", headers=owner, json=interests)
    assert response.status_code == 200
    default = client.get(PREFS, headers=owner)
    assert default.headers["Cache-Control"] == "no-store"
    assert default.json() == {"category_ids": [futsal, board_games, mahjong], "is_default": True}

    assert client.put(PREFS, headers=owner, json={"category_ids": [basketball]}).status_code == 200
    assert client.get(PREFS, headers=owner).json() == {
        "category_ids": [basketball],
        "is_default": False,
    }
    assert client.get(PREFS, headers=other).json()["category_ids"] == []
    assert client.get(PREFS).status_code == 401


def _selection(ids: list[str], pins: list[str], level: int = 3) -> dict[str, object]:
    return {
        "interests": [{"category_id": id_, "self_skill": level} for id_ in ids],
        "pins": pins,
    }


def _effective_selection(client: TestClient, headers: dict[str, str]) -> dict[str, object]:
    profile = client.get(f"{ROOT}/users/me", headers=headers)
    prefs = client.get(PREFS, headers=headers)
    return {
        "interests": sorted(profile.json()["interests"], key=lambda item: item["category_id"]),
        "pins": prefs.json()["category_ids"],
    }


def test_combined_save_validates_both_lists_and_keeps_original_on_failure(
    accounts: Accounts, retired_category: str
) -> None:
    client, (owner, other), _ = accounts
    ids = sorted(_categories(6))
    a, b, c, d, *_ = ids
    original = _selection(ids, [b, a, c])
    saved = client.put(SELECTION, headers=owner, json=original)
    assert saved.status_code == 200
    assert saved.headers["Cache-Control"] == "no-store"
    assert saved.json() == original
    assert _effective_selection(client, owner) == original
    assert _effective_selection(client, other) == _selection([], [])

    invalid = [
        _selection([a], [b]),
        _selection([a], [a, a]),
        _selection([a, a], [a]),
        _selection([a], []),
        _selection([], [a]),
        _selection([a, b, c, d], [a, b, c, d]),
        _selection([a, retired_category], [a]),
        _selection([a, str(uuid4())], [a]),
        _selection([a], [a], level=6),
    ]
    for body in invalid:
        response = client.put(SELECTION, headers=owner, json=body)
        assert response.status_code == 422, (body, response.text)
        assert response.json()["error"]["code"] == "VALIDATION_FAILED"
    assert _effective_selection(client, owner) == original
    assert client.put(SELECTION, json=original).status_code == 401


def test_concurrent_combined_saves_leave_one_complete_selection(accounts: Accounts) -> None:
    client, (owner, _), _ = accounts
    a, b, c = sorted(_categories(3))
    selections = [_selection([a, b], [b, a], 2), _selection([b, c], [c], 5)]
    barrier = Barrier(len(selections))

    def save(selection: dict[str, object]) -> dict[str, object]:
        barrier.wait(timeout=10)
        response = client.put(SELECTION, headers=owner, json=selection)
        assert response.status_code == 200, response.text
        result: dict[str, object] = response.json()
        return result

    with ThreadPoolExecutor(len(selections)) as pool:
        assert list(pool.map(save, selections)) == selections
    assert _effective_selection(client, owner) in selections
