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
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with PostgreSQL (CREATE DATABASE allowed)",
    ),
]


def _user(conn: Connection) -> UUID:
    user = uuid4()
    conn.execute(
        text("""
        INSERT INTO users (id, email, password_hash, display_name)
        VALUES (:id, :email, 'x', 'Migration test')
    """),
        {"id": user, "email": f"{user.hex}@example.com"},
    )
    return user


def _activity(conn: Connection, host: UUID) -> UUID:
    venue, activity = uuid4(), uuid4()
    conn.execute(
        text("""
        INSERT INTO venues (id, name, address, area_id)
        SELECT :id, 'Court', 'x', id FROM regions WHERE code = 'my-kl-city-centre'
    """),
        {"id": venue},
    )
    conn.execute(
        text("""
        INSERT INTO activities (id, organiser_id, category_id, venue_id, title, description,
            time_range, min_players, max_players, waitlist_capacity, fee_minor_units,
            skill_min, skill_max, status, public_slug)
        SELECT :id, :host, id, :venue, 'Session', '',
            tstzrange('2030-01-02 10:00+00', '2030-01-02 11:00+00'), 1, 4, 0, 0, 1, 5,
            'published', :slug
        FROM categories WHERE code = 'futsal'
    """),
        {"id": activity, "host": host, "venue": venue, "slug": activity.hex[:10]},
    )
    return activity


def test_0020_join_attribution_follows_the_impression_and_downgrades(
    scratch: tuple[Connection, Config],
) -> None:
    conn, config = scratch
    command.upgrade(config, "0020_join_attribution")
    conn.commit()
    host, player = _user(conn), _user(conn)
    activity = _activity(conn, host)
    request, impression, rsvp = uuid4(), uuid4(), uuid4()
    params = {
        "id": request,
        "user": player,
        "activity": activity,
        "impression": impression,
        "rsvp": rsvp,
    }
    for statement in (
        """INSERT INTO recommendation_requests (id, request_id, user_id, ranker_version,
            config_hash, feature_schema, candidate_count, context, generated_at)
        VALUES (:id, 'm', :user, 'v0', repeat('0', 64), 'f', 1, '{}', now())""",
        """INSERT INTO recommendation_candidates (recommendation_request_id, activity_id, rank,
            score, features) VALUES (:id, :activity, 1, 1, '{}')""",
        """INSERT INTO recommendation_impressions (id, recommendation_request_id, activity_id,
            position, relevance_score, final_score, served_at)
        VALUES (:impression, :id, :activity, 1, 1, 1, now())""",
        """INSERT INTO rsvps (id, activity_id, user_id, status, time_range, queued_at, version)
        SELECT :rsvp, id, :user, 'confirmed', time_range, now(), 1 FROM activities
        WHERE id = :activity""",
        """INSERT INTO rsvp_status_history (id, rsvp_id, to_status, reason, source,
            impression_id)
        VALUES (gen_random_uuid(), :rsvp, 'confirmed', 'join', 'for_you', :impression)""",
    ):
        conn.execute(text(statement), {k: v for k, v in params.items() if f":{k}" in statement})
    conn.commit()
    # Deleting the user's recommendation data (consent withdrawn) unlinks the join.
    conn.execute(text("DELETE FROM recommendation_requests WHERE id = :id"), {"id": request})
    linked = conn.execute(
        text("SELECT source, impression_id FROM rsvp_status_history WHERE rsvp_id = :id"),
        {"id": rsvp},
    ).one()
    assert (linked.source, linked.impression_id) == ("for_you", None)
    with pytest.raises(IntegrityError):
        conn.execute(
            text("UPDATE rsvp_status_history SET source = 'billboard' WHERE rsvp_id = :id"),
            {"id": rsvp},
        )
    conn.rollback()
    command.downgrade(config, "0019_activity_publish")
    conn.commit()
    columns = conn.execute(
        text("""
        SELECT column_name FROM information_schema.columns
        WHERE table_name = 'rsvp_status_history' AND column_name IN ('source', 'impression_id')
    """)
    ).all()
    assert columns == []
