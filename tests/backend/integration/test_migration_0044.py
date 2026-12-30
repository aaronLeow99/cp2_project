import os
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, text
from sqlalchemy.exc import IntegrityError

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1", reason="Requires PostgreSQL"
    ),
]
RATING = (
    "INSERT INTO skill_ratings SELECT :user, id, :level, 25, :sigma, now() FROM categories"
    " WHERE code = 'sports'"
)


def _refused(conn: Connection, statement: str, **values: object) -> None:
    with pytest.raises(IntegrityError), conn.begin_nested():
        conn.execute(text(statement), values)


def _confirmed_teams(conn: Connection) -> tuple[UUID, UUID]:
    host, venue, activity = uuid4(), uuid4(), uuid4()
    for statement in (
        "INSERT INTO users (id, email, password_hash, display_name)"
        " VALUES (:host, 'host-0044@example.test', 'fixture', 'Host')",
        "INSERT INTO venues (id, name, address, area_id, created_by) SELECT :venue, 'Hall',"
        " '1 Jalan Test', id, :host FROM regions WHERE code = 'my-sgr-petaling-jaya'",
        "INSERT INTO activities (id, organiser_id, category_id, venue_id, public_slug, title,"
        " description, time_range, min_players, max_players, waitlist_capacity,"
        " fee_minor_units, status, teams_enabled) SELECT :activity, :host, id, :venue,"
        " 'a0b1c2d3e4', 'Doubles', '', tstzrange(now(), now() + interval '2 hours'), 2, 8, 0, 0,"
        " 'published', true FROM categories WHERE code = 'sports'",
        "INSERT INTO team_formations VALUES (:activity, 2, 1, now())",
        "INSERT INTO team_members VALUES (:activity, :host, 1)",
    ):
        ids = {"host": host, "venue": venue, "activity": activity}
        conn.execute(text(statement), {name: ids[name] for name in ids if f":{name}" in statement})
    return host, activity


def test_migration_0044_keeps_0043_teams_without_a_result(
    scratch: tuple[Connection, Config],
) -> None:
    conn, config = scratch
    command.upgrade(config, "0043_teams")
    host, activity = _confirmed_teams(conn)
    read = text("SELECT activity_id, team_count, version, confirmed_at FROM team_formations")
    before = conn.execute(read).one()

    command.upgrade(config, "0044_team_results")
    assert conn.execute(read).one() == before
    result = text("SELECT places, rated_at FROM team_formations")
    assert tuple(conn.execute(result).one()) == (None, None)
    assert conn.execute(text("SELECT count(*) FROM team_members")).scalar_one() == 1

    _refused(conn, "UPDATE team_formations SET rated_at = now()")  # there is no result
    _refused(conn, "UPDATE team_formations SET places = '{1}'")  # one place for each team
    _refused(conn, "UPDATE team_formations SET places = '{1,2,3}'")
    conn.execute(text("UPDATE team_formations SET places = '{1,2}', rated_at = now()"))
    _refused(conn, "UPDATE team_formations SET places = NULL")  # it moved the ratings

    _refused(conn, RATING, user=uuid4(), level="beginner", sigma=8)
    _refused(conn, RATING, user=host, level="all_levels", sigma=8)
    _refused(conn, RATING, user=host, level="beginner", sigma=0)
    for level in ("beginner", "advanced"):
        conn.execute(text(RATING), {"user": host, "level": level, "sigma": 8})
    _refused(conn, RATING, user=host, level="beginner", sigma=8)  # one for each level


def test_migration_0044_goes_back_to_0043_and_up_again(scratch: tuple[Connection, Config]) -> None:
    conn, config = scratch
    command.upgrade(config, "0044_team_results")
    host, _ = _confirmed_teams(conn)
    conn.execute(text("UPDATE team_formations SET places = '{2,1}', rated_at = now()"))
    conn.execute(text(RATING), {"user": host, "level": "beginner", "sigma": 8})
    command.downgrade(config, "0043_teams")
    assert conn.execute(text("SELECT to_regclass('skill_ratings')")).scalar_one() is None
    assert tuple(conn.execute(text("SELECT team_count, version FROM team_formations")).one()) == (
        2,
        1,
    )
    command.upgrade(config, "head")
    result = text("SELECT places, rated_at FROM team_formations")
    assert tuple(conn.execute(result).one()) == (None, None)
