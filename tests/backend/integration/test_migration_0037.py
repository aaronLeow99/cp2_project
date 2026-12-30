"""Migration 0037 adds activity and RSVP levels and drops the 1-5 skill fields (ADR 0026, PR 6)."""

import logging
import os
from uuid import UUID

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, inspect, text
from sqlalchemy.exc import IntegrityError

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1", reason="Requires PostgreSQL"
    ),
]

BEFORE = "0036_twelve_categories"
AFTER = "0037_levels"


def _columns(connection: Connection, table: str) -> set[str]:
    return {column["name"] for column in inspect(connection).get_columns(table)}


def _checks(connection: Connection, table: str) -> set[str]:
    return {str(check["name"]) for check in inspect(connection).get_check_constraints(table)}


def _world(connection: Connection) -> dict[str, UUID]:
    """At 0036: two activities (one with a narrow 3-5 range), two RSVPs, one interest, and a
    served recommendation that copied the skill fields into its JSON."""
    user = connection.scalar(
        text(
            "INSERT INTO users (id, email, password_hash, display_name) VALUES"
            " (gen_random_uuid(), 'migration-0037@example.com', 'fixture', 'Guest') RETURNING id"
        )
    )
    guest = connection.scalar(
        text(
            "INSERT INTO users (id, email, password_hash, display_name) VALUES"
            " (gen_random_uuid(), 'migration-0037b@example.com', 'fixture', 'Guest') RETURNING id"
        )
    )
    venue = connection.scalar(
        text(
            "INSERT INTO venues (id, name, address, area_id) SELECT gen_random_uuid(), 'Venue',"
            " 'Fixture address', id FROM regions WHERE code = 'my-kl-city-centre' RETURNING id"
        )
    )
    activities = []
    for day, (low, high) in enumerate(((1, 5), (3, 5))):
        activities.append(
            connection.scalar(
                text("""
                INSERT INTO activities (id, organiser_id, category_id, venue_id, title,
                    description, time_range, min_players, max_players, waitlist_capacity,
                    fee_minor_units, skill_min, skill_max, status, public_slug, schedule_version)
                SELECT gen_random_uuid(), :user, id, :venue, 'Level fixture', '',
                    tstzrange(timestamptz '2027-01-01 10:00+00' + make_interval(days => :day),
                        timestamptz '2027-01-01 11:00+00' + make_interval(days => :day)),
                    1, 4, 0, 0, :low, :high, 'published', :slug, 1
                FROM categories WHERE code = 'sports'
                RETURNING id
            """),
                {
                    "user": user,
                    "venue": venue,
                    "day": day,
                    "low": low,
                    "high": high,
                    "slug": f"LvlMig{day:04d}",
                },
            )
        )
    for activity in activities:
        connection.execute(
            text("""
            INSERT INTO rsvps (id, activity_id, user_id, status, version, queued_at, time_range)
            SELECT gen_random_uuid(), id, :guest, 'confirmed', 1, now(), time_range
            FROM activities WHERE id = :activity
        """),
            {"activity": activity, "guest": guest},
        )
    connection.execute(
        text(
            "INSERT INTO user_interests (user_id, category_id, self_skill)"
            " SELECT :user, id, 4 FROM categories WHERE code = 'sports'"
        ),
        {"user": guest},
    )
    request = connection.scalar(
        text("""
        INSERT INTO recommendation_requests (id, request_id, user_id, ranker_version, config_hash,
            feature_schema, candidate_count, context, generated_at)
        VALUES (gen_random_uuid(), 'fixture', :user, 'fixture', repeat('a', 64),
            'rq1-candidate-v1', 1,
            jsonb_build_object('interests', jsonb_build_array(jsonb_build_object('self_skill', 4))),
            now())
        RETURNING id
    """),
        {"user": guest},
    )
    connection.execute(
        text("""
        INSERT INTO recommendation_candidates (recommendation_request_id, activity_id, rank,
            score, features)
        VALUES (:request, :activity, 1, 0.5,
            jsonb_build_object('skill_min', 3, 'skill_max', 5, 'self_skill', 4))
    """),
        {"request": request, "activity": activities[1]},
    )
    return {"user": user, "guest": guest, "request": request}


def _research(connection: Connection) -> list[tuple[object, ...]]:
    return [
        tuple(row)
        for row in connection.execute(
            text(
                "SELECT r.feature_schema, r.context, c.features FROM recommendation_requests r"
                " JOIN recommendation_candidates c ON c.recommendation_request_id = r.id"
            )
        )
    ]


def _assert_levels(connection: Connection) -> None:
    assert "level" in _columns(connection, "activities")
    assert not {"skill_min", "skill_max"} & _columns(connection, "activities")
    assert {"level", "level_at"} <= _columns(connection, "rsvps")
    assert "self_skill" not in _columns(connection, "user_interests")
    assert "ck_activities_level" in _checks(connection, "activities")
    assert "ck_activities_skill_range" not in _checks(connection, "activities")
    assert "ck_rsvps_level" in _checks(connection, "rsvps")
    # Every old activity is All levels, the narrow 3-5 one too; every RSVP keeps no level.
    assert connection.execute(
        text("SELECT level, count(*) FROM activities GROUP BY level")
    ).tuples().all() == [("all_levels", 2)]
    assert connection.scalar(text("SELECT count(*) FROM rsvps WHERE level IS NULL")) == 2
    assert connection.scalar(text("SELECT count(*) FROM rsvps WHERE level_at IS NOT NULL")) == 0


def test_levels_up_down_and_up_again(
    scratch: tuple[Connection, Config], caplog: pytest.LogCaptureFixture
) -> None:
    connection, config = scratch
    command.upgrade(config, BEFORE)
    connection.commit()
    _world(connection)
    connection.commit()
    research = _research(connection)

    with caplog.at_level(logging.INFO, logger="alembic.runtime.migration"):
        command.upgrade(config, AFTER)
    connection.commit()
    assert [r.getMessage() for r in caplog.records if r.getMessage().startswith("0037:")] == [
        "0037: 2 activities set to all_levels",
        "0037: 2 rsvps keep no level",
        "0037: dropped self_skill from 1 interests",
    ]
    _assert_levels(connection)
    # Served recommendations are records of what was served: their JSON stays as it was.
    assert _research(connection) == research

    connection.execute(
        text("UPDATE activities SET level = 'advanced' WHERE public_slug = 'LvlMig0001'")
    )
    connection.execute(text("UPDATE rsvps SET level = 'beginner', level_at = now()"))
    connection.commit()
    caplog.clear()
    with caplog.at_level(logging.INFO, logger="alembic.runtime.migration"):
        command.downgrade(config, BEFORE)
    connection.commit()
    assert [r.getMessage() for r in caplog.records if r.getMessage().startswith("0037:")] == [
        "0037: 1 interests set to self_skill 3",
        "0037: dropped the level of 2 rsvps",
        "0037: 2 activities set to skill 1 to 5 (dropped 1 non-default levels)",
    ]
    assert {"skill_min", "skill_max"} <= _columns(connection, "activities")
    assert "level" not in _columns(connection, "activities")
    assert not {"level", "level_at"} & _columns(connection, "rsvps")
    assert "ck_activities_skill_range" in _checks(connection, "activities")
    assert "ck_user_interests_skill" in _checks(connection, "user_interests")
    assert connection.execute(
        text("SELECT skill_min, skill_max, count(*) FROM activities GROUP BY 1, 2")
    ).tuples().all() == [(1, 5, 2)]
    assert connection.scalar(text("SELECT self_skill FROM user_interests")) == 3
    assert _research(connection) == research

    command.upgrade(config, AFTER)
    connection.commit()
    _assert_levels(connection)
    assert _research(connection) == research


def test_levels_from_an_empty_database_and_the_checks(
    scratch: tuple[Connection, Config],
) -> None:
    connection, config = scratch
    command.upgrade(config, "head")
    connection.commit()
    assert "level" in _columns(connection, "activities")
    ids = _world_at_head(connection)
    for statement in (
        "UPDATE activities SET level = 'expert' WHERE id = :activity",
        "UPDATE activities SET level = NULL WHERE id = :activity",
        "UPDATE rsvps SET level = 'all_levels' WHERE id = :rsvp",
        "UPDATE rsvps SET level = 'expert' WHERE id = :rsvp",
    ):
        with pytest.raises(IntegrityError):
            connection.execute(text(statement), ids)
        connection.rollback()
    for level in ("beginner", "intermediate", "advanced", None):
        connection.execute(
            text("UPDATE rsvps SET level = :level WHERE id = :rsvp"), {**ids, "level": level}
        )
    connection.commit()


def _world_at_head(connection: Connection) -> dict[str, UUID]:
    user = connection.scalar(
        text(
            "INSERT INTO users (id, email, password_hash, display_name) VALUES"
            " (gen_random_uuid(), 'migration-0037c@example.com', 'fixture', 'Guest') RETURNING id"
        )
    )
    venue = connection.scalar(
        text(
            "INSERT INTO venues (id, name, address, area_id) SELECT gen_random_uuid(), 'Venue',"
            " 'Fixture address', id FROM regions WHERE code = 'my-kl-city-centre' RETURNING id"
        )
    )
    activity = connection.scalar(
        text("""
        INSERT INTO activities (id, organiser_id, category_id, venue_id, title, description,
            time_range, min_players, max_players, waitlist_capacity, fee_minor_units, status,
            public_slug, schedule_version)
        SELECT gen_random_uuid(), :user, id, :venue, 'Level fixture', '',
            tstzrange('2027-01-01 10:00+00', '2027-01-01 11:00+00'), 1, 4, 0, 0, 'published',
            'LvlMigHead', 1
        FROM categories WHERE code = 'sports'
        RETURNING id
    """),
        {"user": user, "venue": venue},
    )
    assert (
        connection.scalar(text("SELECT level FROM activities WHERE id = :id"), {"id": activity})
        == "all_levels"
    )
    rsvp = connection.scalar(
        text("""
        INSERT INTO rsvps (id, activity_id, user_id, status, version, queued_at, time_range)
        SELECT gen_random_uuid(), id, :user, 'confirmed', 1, now(), time_range
        FROM activities WHERE id = :activity RETURNING id
    """),
        {"activity": activity, "user": user},
    )
    connection.commit()
    return {"activity": activity, "rsvp": rsvp}
