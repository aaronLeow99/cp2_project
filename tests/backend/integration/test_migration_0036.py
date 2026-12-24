"""Migration 0036 replaces the twelve old categories with the twelve broad ones (ADR 0026, PR 5)."""

import logging
import os
from uuid import UUID

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, inspect, text

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1", reason="Requires PostgreSQL"
    ),
]

BEFORE = "0035_drop_badges"
AFTER = "0036_twelve_categories"
# ui-spec 7.3 and the owner's default (2026-12-23), in API order.
NEW = {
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
OLD_IDS = {
    "futsal": "498d10d3-df01-4dec-a2bc-2c181696f57c",
    "badminton": "c619b919-e3e0-4168-b1d6-a2361830a622",
    "board-games": "780a5b6b-4ec2-43e2-bd2c-ccd937ca8cb0",
    "mahjong": "83b9268c-976d-4921-b814-898ca04f651b",
}


def _code(connection: Connection, table: str, where: str, value: object) -> list[str]:
    return list(
        connection.scalars(
            text(
                f"SELECT c.code FROM {table} t JOIN categories c ON c.id = t.category_id"
                f" WHERE {where} ORDER BY 1"
            ),
            {"value": value},
        )
    )


def _activity(connection: Connection, user: UUID, venue: UUID, code: str, day: int) -> UUID:
    """A published activity titled `code` in the old category `code`, `day` days into 2027."""
    activity: UUID = connection.scalar(
        text("""
        INSERT INTO activities (id, organiser_id, category_id, venue_id, title, description,
            time_range, min_players, max_players, waitlist_capacity, fee_minor_units,
            skill_min, skill_max, status, public_slug, schedule_version)
        SELECT gen_random_uuid(), :user, id, :venue, :code, '',
            tstzrange(timestamptz '2027-01-01 10:00+00' + make_interval(days => :day),
                timestamptz '2027-01-01 11:00+00' + make_interval(days => :day)),
            1, 4, 0, 0, 1, 5, 'published', :slug, 1
        FROM categories WHERE code = :code
        RETURNING id
    """),
        {"user": user, "venue": venue, "code": code, "day": day, "slug": f"CatMig{day:04d}"},
    )
    return activity


def _world(connection: Connection) -> dict[str, UUID]:
    """At 0035: one activity in each of six old categories, a user whose interests and pins
    merge, and a served recommendation that copied an old category id into its JSON."""
    user = connection.scalar(
        text(
            "INSERT INTO users (id, email, password_hash, display_name) VALUES"
            " (gen_random_uuid(), 'migration-0036@example.com', 'fixture', 'Guest') RETURNING id"
        )
    )
    venue = connection.scalar(
        text(
            "INSERT INTO venues (id, name, address, area_id) SELECT gen_random_uuid(), 'Venue',"
            " 'Fixture address', id FROM regions WHERE code = 'my-kl-city-centre' RETURNING id"
        )
    )
    for day, code in enumerate(("futsal", "badminton", "mahjong", "hiking", "running", "karaoke")):
        _activity(connection, user, venue, code, day)
    for code, skill in (("futsal", 2), ("badminton", 4), ("board-games", 3)):
        connection.execute(
            text(
                "INSERT INTO user_interests (user_id, category_id, self_skill)"
                " SELECT :user, id, :skill FROM categories WHERE code = :code"
            ),
            {"user": user, "code": code, "skill": skill},
        )
    for code, position in (("badminton", 1), ("board-games", 2), ("futsal", 3)):
        connection.execute(
            text(
                "INSERT INTO user_category_prefs (user_id, category_id, position)"
                " SELECT :user, id, :position FROM categories WHERE code = :code"
            ),
            {"user": user, "code": code, "position": position},
        )
    request = connection.scalar(
        text("""
        INSERT INTO recommendation_requests (id, request_id, user_id, ranker_version, config_hash,
            feature_schema, candidate_count, context, generated_at)
        VALUES (gen_random_uuid(), 'fixture', :user, 'fixture', repeat('a', 64), 'v1', 1,
            jsonb_build_object('category_id', CAST(:old AS text)), now())
        RETURNING id
    """),
        {"user": user, "old": OLD_IDS["mahjong"]},
    )
    connection.execute(
        text("""
        INSERT INTO recommendation_candidates (recommendation_request_id, activity_id, rank,
            score, features)
        SELECT :request, id, 1, 0.5, jsonb_build_object('category_id', CAST(:old AS text))
        FROM activities WHERE title = 'mahjong'
    """),
        {"request": request, "old": OLD_IDS["mahjong"]},
    )
    return {"user": user, "request": request}


def _research(connection: Connection) -> list[tuple[object, ...]]:
    return [
        tuple(row)
        for row in connection.execute(
            text(
                "SELECT r.context, c.features FROM recommendation_requests r"
                " JOIN recommendation_candidates c ON c.recommendation_request_id = r.id"
            )
        )
    ]


def _assert_twelve(connection: Connection, user: UUID) -> None:
    rows = connection.execute(
        text("SELECT code, asks_level, is_pilot, is_outdoor FROM categories ORDER BY sort_order")
    ).all()
    assert [(code, asks) for code, asks, _, _ in rows] == list(NEW.items())
    assert [code for code, _, pilot, _ in rows if pilot] == ["sports", "tabletop-games"]
    assert [code for code, _, _, outdoor in rows if outdoor] == ["outdoor-adventure"]
    columns = {column["name"] for column in inspect(connection).get_columns("categories")}
    assert {"cover_color_key", "is_team_based"}.isdisjoint(columns)
    assert "asks_level" in columns
    assert dict(
        connection.execute(
            text(
                "SELECT a.title, c.code FROM activities a JOIN categories c ON c.id = a.category_id"
            )
        )
        .tuples()
        .all()
    ) == {
        "futsal": "sports",
        "badminton": "sports",
        "mahjong": "tabletop-games",
        "hiking": "outdoor-adventure",
        "running": "fitness-wellness",
        "karaoke": "music-performance",
    }
    # Two Sports interests merge into one at the higher level; pins renumber from 1.
    assert connection.execute(
        text(
            "SELECT c.code, i.self_skill FROM user_interests i"
            " JOIN categories c ON c.id = i.category_id WHERE i.user_id = :user ORDER BY 1"
        ),
        {"user": user},
    ).tuples().all() == [("sports", 4), ("tabletop-games", 3)]
    assert connection.execute(
        text(
            "SELECT c.code, p.position FROM user_category_prefs p"
            " JOIN categories c ON c.id = p.category_id WHERE p.user_id = :user ORDER BY 2"
        ),
        {"user": user},
    ).tuples().all() == [("sports", 1), ("tabletop-games", 2)]


def test_categories_up_down_and_up_again(
    scratch: tuple[Connection, Config], caplog: pytest.LogCaptureFixture
) -> None:
    connection, config = scratch
    command.upgrade(config, BEFORE)
    connection.commit()
    ids = _world(connection)
    connection.commit()
    research = _research(connection)

    with caplog.at_level(logging.INFO, logger="alembic.runtime.migration"):
        command.upgrade(config, AFTER)
    connection.commit()
    assert [r.getMessage() for r in caplog.records if r.getMessage().startswith("0036:")] == [
        "0036: upgrade moved 6 activities",
        "0036: upgrade moved 3 interests into 2",
        "0036: upgrade moved 3 pins into 2",
        "0036: deleted 12 old categories",
    ]
    _assert_twelve(connection, ids["user"])
    # Served recommendations keep the old id in their JSON; nothing references it.
    assert _research(connection) == research
    assert OLD_IDS["mahjong"] not in [
        str(value) for value in connection.scalars(text("SELECT id FROM categories"))
    ]

    command.downgrade(config, BEFORE)
    connection.commit()
    # The old rows and columns come back with their ids; the merges stay merged.
    schema = inspect(connection)
    columns = {column["name"] for column in schema.get_columns("categories")}
    assert {"cover_color_key", "is_team_based"} <= columns and "asks_level" not in columns
    assert any(
        check["name"] == "ck_categories_cover_color_key"
        for check in schema.get_check_constraints("categories")
    )
    assert connection.scalar(text("SELECT count(*) FROM categories")) == 12
    for code, old in OLD_IDS.items():
        assert (
            str(connection.scalar(text("SELECT id FROM categories WHERE code = :c"), {"c": code}))
            == old
        )
    assert dict(
        connection.execute(
            text(
                "SELECT a.title, c.code FROM activities a JOIN categories c ON c.id = a.category_id"
            )
        )
        .tuples()
        .all()
    ) == {
        "futsal": "futsal",
        "badminton": "futsal",
        "mahjong": "board-games",
        "hiking": "hiking",
        "running": "running",
        "karaoke": "karaoke",
    }
    assert _code(connection, "user_interests", "t.user_id = :value", ids["user"]) == [
        "board-games",
        "futsal",
    ]
    assert _research(connection) == research

    command.upgrade(config, AFTER)
    connection.commit()
    _assert_twelve(connection, ids["user"])
    assert _research(connection) == research


def test_an_activity_in_each_old_category_keeps_its_id_and_moves(
    scratch: tuple[Connection, Config],
) -> None:
    # Every old code and its broad category (owner, 2026-12-23), written out here rather than
    # read from the migration.
    moves = {
        "futsal": "sports",
        "badminton": "sports",
        "basketball": "sports",
        "volleyball": "sports",
        "pickleball": "sports",
        "table-tennis": "sports",
        "football": "sports",
        "board-games": "tabletop-games",
        "mahjong": "tabletop-games",
        "hiking": "outdoor-adventure",
        "running": "fitness-wellness",
        "karaoke": "music-performance",
    }
    connection, config = scratch
    command.upgrade(config, BEFORE)
    connection.commit()
    assert sorted(connection.scalars(text("SELECT code FROM categories"))) == sorted(moves)
    user = connection.scalar(
        text(
            "INSERT INTO users (id, email, password_hash, display_name) VALUES"
            " (gen_random_uuid(), 'every-0036@example.com', 'fixture', 'Guest') RETURNING id"
        )
    )
    venue = connection.scalar(
        text(
            "INSERT INTO venues (id, name, address, area_id) SELECT gen_random_uuid(), 'Venue',"
            " 'Fixture address', id FROM regions WHERE code = 'my-kl-city-centre' RETURNING id"
        )
    )
    old = {_activity(connection, user, venue, code, day): code for day, code in enumerate(moves)}
    connection.commit()
    assert len(old) == 12

    command.upgrade(config, AFTER)
    connection.commit()
    moved = dict(
        connection.execute(
            text("SELECT a.id, c.code FROM activities a JOIN categories c ON c.id = a.category_id")
        )
        .tuples()
        .all()
    )
    assert connection.scalar(text("SELECT count(*) FROM activities")) == 12
    assert moved == {activity: moves[code] for activity, code in old.items()}


def test_downgrade_refuses_while_a_new_only_category_is_used(
    scratch: tuple[Connection, Config],
) -> None:
    connection, config = scratch
    command.upgrade(config, AFTER)
    connection.commit()
    connection.execute(
        text(
            "INSERT INTO users (id, email, password_hash, display_name) VALUES"
            " (gen_random_uuid(), 'refuse-0036@example.com', 'fixture', 'Guest')"
        )
    )
    connection.execute(
        text(
            "INSERT INTO user_interests (user_id, category_id, self_skill)"
            " SELECT u.id, c.id, 3 FROM users u, categories c WHERE c.code = 'video-games'"
        )
    )
    connection.commit()
    with pytest.raises(RuntimeError, match="video-games"):
        command.downgrade(config, BEFORE)
    connection.rollback()
    assert connection.scalar(text("SELECT version_num FROM alembic_version")) == AFTER
    assert connection.scalar(text("SELECT count(*) FROM categories")) == 12
