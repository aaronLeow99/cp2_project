import os
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import text

from gatherx.core.database import get_engine
from gatherx.worker import dispatch
from gatherx.worker.celery_app import app as celery_app

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1", reason="Requires PostgreSQL"
    ),
]

INFRASTRUCTURE = (
    "email_tokens",
    "refresh_tokens",
    "outbox_events",
    "scheduled_tasks",
    "rsvp_request_receipts",
)
RETAINED = (
    "recommendation_requests",
    "recommendation_candidates",
    "recommendation_impressions",
    "attendance_events",
    "attendance_labels",
    "rsvps",
)


def test_daily_cleanup_keeps_research_and_attendance(monkeypatch: pytest.MonkeyPatch) -> None:
    with get_engine().connect() as conn, conn.begin():
        for table in (*INFRASTRUCTURE, *RETAINED):
            conn.execute(text(f"CREATE TEMP TABLE {table} (LIKE public.{table} INCLUDING ALL)"))
        conn.execute(
            text(
                "ALTER TABLE refresh_tokens ADD FOREIGN KEY (replaced_by_id) "
                "REFERENCES refresh_tokens(id)"
            )
        )
        uid, preserved, older, newer, activity_id, rsvp_id, recommendation_id = (
            uuid4() for _ in range(7)
        )
        now = datetime.now(UTC)
        values = {
            "user": uid,
            "preserved": preserved,
            "older": older,
            "newer": newer,
            "activity": activity_id,
            "rsvp": rsvp_id,
            "recommendation": recommendation_id,
            "now": now,
            "old_token": now - timedelta(days=8),
            "recent_token": now - timedelta(days=6),
            "old": now - timedelta(days=31),
            "recent": now - timedelta(days=29),
        }
        conn.execute(
            text("""
            INSERT INTO email_tokens (id, user_id, token_hash, purpose, expires_at)
            SELECT gen_random_uuid(), :user, repeat(md5(CAST(seq AS text)), 2), 'reset_password',
                   :old_token
            FROM generate_series(1, 1001) AS seq
        """),
            values,
        )
        conn.execute(
            text("""
            INSERT INTO email_tokens (id, user_id, token_hash, purpose, expires_at, used_at)
            VALUES (:preserved, :user, repeat('a', 64), 'verify_email', :recent_token, :old_token),
                   (gen_random_uuid(), :user, repeat('b', 64), 'verify_email',
                    :now + interval '1 day', :now - interval '1 day')
        """),
            values,
        )
        conn.execute(
            text("""
            INSERT INTO refresh_tokens (
                id, user_id, family_id, token_hash, expires_at, replaced_by_id
            )
            VALUES (:newer, :user, :user, repeat('c', 64), :old_token, NULL),
                   (:older, :user, :user, repeat('d', 64), :old_token - interval '1 hour', :newer),
                   (:preserved, :user, :preserved, repeat('e', 64), :recent_token, NULL),
                   (gen_random_uuid(), :user, :user, repeat('f', 64),
                    :now + interval '1 day', NULL)
        """),
            values,
        )
        conn.execute(
            text("""
            INSERT INTO outbox_events (
                id, event_type, event_version, aggregate_type, aggregate_id, payload,
                correlation_id, idempotency_key, status, available_at, published_at
            ) VALUES
                (gen_random_uuid(), 'x', 1, 'user', :user, '{}', 'test', 'old-published',
                 'published', :old, :old),
                (gen_random_uuid(), 'x', 1, 'user', :user, '{}', 'test', 'old-failed',
                 'failed', :old, NULL),
                (gen_random_uuid(), 'x', 1, 'user', :user, '{}', 'test', 'recent-published',
                 'published', :old, :recent),
                (gen_random_uuid(), 'x', 1, 'user', :user, '{}', 'test', 'recent-failed',
                 'failed', :recent, NULL),
                (gen_random_uuid(), 'x', 1, 'user', :user, '{}', 'test', 'still-pending',
                 'pending', :old, NULL)
        """),
            values,
        )
        conn.execute(
            text("""
            INSERT INTO scheduled_tasks (
                id, kind, activity_id, due_at, idempotency_key, status,
                processed_at, next_attempt_at
            ) VALUES
                (gen_random_uuid(), 'x', :activity, :old, 'old-success', 'succeeded', :old, NULL),
                (gen_random_uuid(), 'x', :activity, :old, 'old-failed', 'failed', NULL, :old),
                (gen_random_uuid(), 'x', :activity, :old, 'recent-success',
                 'succeeded', :recent, NULL),
                (gen_random_uuid(), 'x', :activity, :old, 'recent-failed', 'failed', NULL, :recent),
                (gen_random_uuid(), 'x', :activity, :old, 'processing', 'processing', NULL, NULL)
        """),
            values,
        )
        conn.execute(
            text("""
            INSERT INTO rsvp_request_receipts
                (user_id, operation, key, target_id, target_version, response, created_at)
            VALUES (:user, 'join', 'expired', :activity, 1, '{}', :old_token),
                   (:user, 'join', 'live', :activity, 1, '{}', :recent_token)
        """),
            values,
        )
        conn.execute(
            text("""
            INSERT INTO rsvps (id, activity_id, user_id, status, time_range, attendance_status)
            VALUES (:rsvp, :activity, :user, 'confirmed',
                    tstzrange(:old, :old + interval '1 hour'), 'attended')
        """),
            values,
        )
        conn.execute(
            text("""
            INSERT INTO attendance_events (id, rsvp_id, event_type, recorded_at)
            VALUES (gen_random_uuid(), :rsvp, 'verified_present', :old)
        """),
            values,
        )
        conn.execute(
            text("""
            INSERT INTO attendance_labels
                (id, rsvp_id, label, label_version, source, verified_by, verified_at, created_at)
            VALUES (gen_random_uuid(), :rsvp, 'attended', 1, 'organiser', :user, :old, :old)
        """),
            values,
        )
        conn.execute(
            text("""
            INSERT INTO recommendation_requests
                (id, request_id, user_id, ranker_version, config_hash, feature_schema,
                 candidate_count, context, generated_at)
            VALUES (:recommendation, 'fixture', :user, 'fixture', repeat('a', 64),
                    'fixture', 1, '{}', :old)
        """),
            values,
        )
        conn.execute(
            text("""
            INSERT INTO recommendation_candidates
                (recommendation_request_id, activity_id, rank, score, features)
            VALUES (:recommendation, :activity, 1, 1, '{}')
        """),
            values,
        )
        conn.execute(
            text("""
            INSERT INTO recommendation_impressions
                (id, recommendation_request_id, activity_id, position, relevance_score,
                 final_score, served_at)
            VALUES (gen_random_uuid(), :recommendation, :activity, 1, 1, 1, :old)
        """),
            values,
        )
        before = {
            table: conn.scalar(text(f"SELECT jsonb_agg(to_jsonb(work)) FROM {table} AS work"))
            for table in RETAINED
        }
        monkeypatch.setattr(dispatch, "get_engine", lambda: conn)
        # More than 1,000 email rows plus a two-row refresh chain and terminal work.
        assert dispatch.purge_infrastructure() == 1008
        assert dispatch.purge_infrastructure() == 0
        assert conn.scalar(text("SELECT count(*) FROM email_tokens")) == 2
        assert conn.scalar(text("SELECT count(*) FROM refresh_tokens")) == 2
        assert set(conn.scalars(text("SELECT idempotency_key FROM outbox_events"))) == {
            "recent-published",
            "recent-failed",
            "still-pending",
        }
        assert set(conn.scalars(text("SELECT idempotency_key FROM scheduled_tasks"))) == {
            "recent-success",
            "recent-failed",
            "processing",
        }
        assert list(conn.scalars(text("SELECT key FROM rsvp_request_receipts"))) == ["live"]
        assert before == {
            table: conn.scalar(text(f"SELECT jsonb_agg(to_jsonb(work)) FROM {table} AS work"))
            for table in RETAINED
        }
        conn.rollback()


def test_beat_schedules_cleanup_once_a_day() -> None:
    entry = celery_app.conf.beat_schedule["purge-infrastructure"]
    assert entry["task"] == "gatherx.infrastructure.purge"
    assert entry["schedule"].hour == {3}
    assert entry["schedule"].minute == {15}
