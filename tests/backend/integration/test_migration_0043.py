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


def _refused(conn: Connection, statement: str, **values: object) -> None:
    with pytest.raises(IntegrityError), conn.begin_nested():
        conn.execute(text(statement), values)


def _hosted_activity(conn: Connection) -> tuple[UUID, UUID]:
    host, venue, activity = uuid4(), uuid4(), uuid4()
    conn.execute(
        text(
            "INSERT INTO users (id, email, password_hash, display_name)"
            " VALUES (:id, 'host-0043@example.test', 'fixture', 'Host')"
        ),
        {"id": host},
    )
    conn.execute(
        text(
            "INSERT INTO venues (id, name, address, area_id, created_by) SELECT :id, 'Hall',"
            " '1 Jalan Test', id, :host FROM regions WHERE code = 'my-sgr-petaling-jaya'"
        ),
        {"id": venue, "host": host},
    )
    conn.execute(
        text(
            "INSERT INTO activities (id, organiser_id, category_id, venue_id, public_slug, title,"
            " description, time_range, min_players, max_players, waitlist_capacity,"
            " fee_minor_units, status) SELECT :id, :host, id, :venue, 'a0b1c2d3e4', 'Doubles', '',"
            " tstzrange(now(), now() + interval '2 hours'), 2, 8, 0, 0, 'published'"
            " FROM categories WHERE code = 'sports'"
        ),
        {"id": activity, "host": host, "venue": venue},
    )
    return host, activity


def test_migration_0043_leaves_teams_off_and_keeps_0042_activities(
    scratch: tuple[Connection, Config],
) -> None:
    conn, config = scratch
    command.upgrade(config, "0042_account_deletion")
    host, activity = _hosted_activity(conn)
    read = text(
        "SELECT organiser_id, title, time_range, max_players, level, status, version, updated_at"
        " FROM activities WHERE id = :id"
    )
    before = conn.execute(read, {"id": activity}).one()

    command.upgrade(config, "0043_teams")
    assert conn.execute(read, {"id": activity}).one() == before
    switch = text("SELECT teams_enabled FROM activities WHERE id = :id")
    assert conn.execute(switch, {"id": activity}).scalar_one() is False

    member = "INSERT INTO team_members VALUES (:activity, :user, :team)"
    _refused(conn, member, activity=activity, user=host, team=1)  # nothing is confirmed yet
    confirm = "INSERT INTO team_formations VALUES (:activity, :teams, :version, now())"
    _refused(conn, confirm, activity=activity, teams=1, version=1)
    _refused(conn, confirm, activity=activity, teams=2, version=0)
    _refused(conn, confirm, activity=uuid4(), teams=2, version=1)
    conn.execute(text(confirm), {"activity": activity, "teams": 2, "version": 1})
    _refused(conn, confirm, activity=activity, teams=3, version=2)  # one set for each activity
    _refused(conn, member, activity=activity, user=host, team=0)
    _refused(conn, member, activity=activity, user=uuid4(), team=1)
    conn.execute(text(member), {"activity": activity, "user": host, "team": 1})
    _refused(conn, member, activity=activity, user=host, team=2)  # one team for each person
    # The teams go with the activity.
    conn.execute(text("DELETE FROM activities WHERE id = :id"), {"id": activity})
    left = "SELECT (SELECT count(*) FROM team_formations) + (SELECT count(*) FROM team_members)"
    assert conn.execute(text(left)).scalar_one() == 0


def test_migration_0043_goes_back_to_0042_and_up_again(scratch: tuple[Connection, Config]) -> None:
    conn, config = scratch
    command.upgrade(config, "0043_teams")
    _, activity = _hosted_activity(conn)
    conn.execute(text("UPDATE activities SET teams_enabled = true"))
    conn.execute(text("INSERT INTO team_formations VALUES (:id, 2, 1, now())"), {"id": activity})
    command.downgrade(config, "0042_account_deletion")
    tables = "SELECT to_regclass('team_formations'), to_regclass('team_members')"
    assert tuple(conn.execute(text(tables)).one()) == (None, None)
    assert conn.execute(text("SELECT title FROM activities")).scalar_one() == "Doubles"
    command.upgrade(config, "head")
    assert conn.execute(text("SELECT teams_enabled FROM activities")).scalar_one() is False
