import os
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, inspect, text
from sqlalchemy.exc import DataError, IntegrityError

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1", reason="Requires PostgreSQL"
    ),
]


def _fixture(connection: Connection) -> tuple[UUID, UUID]:
    row = connection.execute(
        text("""
        WITH host AS (
            INSERT INTO users (id, email, password_hash, display_name)
            VALUES (gen_random_uuid(), 'migration-0028@example.com', 'fixture', 'Host')
            RETURNING id
        ), venue AS (
            INSERT INTO venues (id, name, address, area_id)
            SELECT gen_random_uuid(), 'Venue', 'Fixture address', id
            FROM regions WHERE code = 'my-kl-city-centre' RETURNING id
        ), activity AS (
            INSERT INTO activities (id, organiser_id, category_id, venue_id, title, description,
                time_range, min_players, max_players, waitlist_capacity, fee_minor_units,
                skill_min, skill_max, status, public_slug)
            SELECT gen_random_uuid(), host.id, categories.id, venue.id, 'Existing', '',
                tstzrange('2030-01-02 10:00+00', '2030-01-02 11:00+00'), 1, 4, 0, 0, 1, 5,
                'published', 'PollMig001'
            FROM host CROSS JOIN venue CROSS JOIN categories WHERE categories.code = 'futsal'
            RETURNING id
        )
        SELECT activity.id, host.id FROM activity CROSS JOIN host
    """)
    ).one()
    return row[0], row[1]


def _message(
    connection: Connection, activity: UUID, user: UUID | None, kind: str, body: str
) -> UUID:
    message_id = uuid4()
    connection.execute(
        text("""
        INSERT INTO chat_messages (id, activity_id, user_id, kind, client_message_id, body,
            system_code, created_at)
        VALUES (:id, :activity, :user, :kind, :key, :body, :code, now())
    """),
        {
            "id": message_id,
            "activity": activity,
            "user": user,
            "kind": kind,
            "key": uuid4() if user is not None else None,
            "body": body,
            "code": "cancelled" if kind == "system" else None,
        },
    )
    return message_id


def test_poll_migration_enforces_one_vote_per_member_and_cascades(
    scratch: tuple[Connection, Config],
) -> None:
    connection, config = scratch
    command.upgrade(config, "0027_chat_cancel_reason")
    connection.commit()
    activity, host = _fixture(connection)
    text_message = _message(connection, activity, host, "text", "Before polls")
    connection.commit()

    command.upgrade(config, "0028_chat_polls")
    connection.commit()
    schema = inspect(connection)
    assert {"chat_polls", "chat_poll_options", "chat_poll_votes"} <= set(schema.get_table_names())
    assert schema.get_pk_constraint("chat_poll_votes")["constrained_columns"] == [
        "message_id",
        "user_id",
    ]
    # Existing messages are untouched and the other kinds are still validated.
    assert connection.scalar(
        text("SELECT body FROM chat_messages WHERE id = :id"), {"id": text_message}
    )
    with pytest.raises(IntegrityError):
        _message(connection, activity, None, "poll", "A poll has an author")
    connection.rollback()
    with pytest.raises(IntegrityError):
        _message(connection, activity, host, "poll", "x" * 201)
    connection.rollback()

    poll = _message(connection, activity, host, "poll", "Which court?")
    other = _message(connection, activity, host, "poll", "Which colour?")
    for message in (poll, other):
        connection.execute(
            text("INSERT INTO chat_polls (message_id, activity_id) VALUES (:id, :activity)"),
            {"id": message, "activity": activity},
        )
    options = {}
    for message, label, position in ((poll, "A", 0), (poll, "B", 1), (other, "Red", 0)):
        options[(message, label)] = connection.scalar(
            text(
                "INSERT INTO chat_poll_options (id, message_id, position, label) "
                "VALUES (gen_random_uuid(), :message, :position, :label) RETURNING id"
            ),
            {"message": message, "position": position, "label": label},
        )
    connection.commit()
    assert (
        connection.scalar(
            text("SELECT revision FROM chat_polls WHERE message_id = :id"), {"id": poll}
        )
        == 0
    )

    def option(message: UUID, label: str, position: int) -> None:
        connection.execute(
            text(
                "INSERT INTO chat_poll_options (id, message_id, position, label) "
                "VALUES (gen_random_uuid(), :message, :position, :label)"
            ),
            {"message": message, "position": position, "label": label},
        )

    for args in (
        (poll, "A", 2),
        (poll, "C", 1),
        (poll, "C", 6),
        (poll, "", 2),
        (poll, "x" * 81, 2),
    ):
        with pytest.raises((IntegrityError, DataError)):
            option(*args)
        connection.rollback()

    def vote(message: UUID, chosen: object) -> None:
        connection.execute(
            text(
                "INSERT INTO chat_poll_votes "
                "(message_id, user_id, option_id, voted_at, updated_at) "
                "VALUES (:message, :user, :option, now(), now())"
            ),
            {"message": message, "user": host, "option": chosen},
        )

    vote(poll, options[(poll, "A")])
    connection.commit()
    with pytest.raises(IntegrityError):  # INV-27: a second vote by the same member
        vote(poll, options[(poll, "B")])
    connection.rollback()
    with pytest.raises(IntegrityError):  # an option that belongs to another poll
        connection.execute(text("DELETE FROM chat_poll_votes WHERE message_id = :id"), {"id": poll})
        vote(poll, options[(other, "Red")])
    connection.rollback()

    connection.execute(text("DELETE FROM chat_messages WHERE id = :id"), {"id": poll})
    connection.commit()
    for table in ("chat_polls", "chat_poll_options", "chat_poll_votes"):
        assert (
            connection.scalar(
                text(f"SELECT count(*) FROM {table} WHERE message_id = :id"), {"id": poll}
            )
            == 0
        )

    command.downgrade(config, "0027_chat_cancel_reason")
    connection.commit()
    schema = inspect(connection)
    assert set(schema.get_table_names()).isdisjoint(
        {"chat_polls", "chat_poll_options", "chat_poll_votes"}
    )
    assert connection.scalar(text("SELECT count(*) FROM chat_messages WHERE kind = 'poll'")) == 0
    assert connection.scalar(text("SELECT count(*) FROM chat_messages")) == 1
