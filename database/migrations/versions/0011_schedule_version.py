"""Add activities.schedule_version and scheduled_tasks.rsvp_version; re-key reminder tasks.

Reminder keys change from `rsvp_id:kind:rsvp_version` to `rsvp_id:kind:schedule_version` and
label_finalise keys from `v{activity version}` to `v{schedule_version}` (system_design §10.2).
The worker now reads the RSVP version from `scheduled_tasks.rsvp_version`, not from the key.

Order matters so that no rewritten key collides with an old one:
1. backfill rsvp_version from the old reminder keys;
2. keep one unfinished task per (rsvp_id, kind) or (activity_id, label_finalise), the latest
   due_at; the others become cancelled with a `:legacy` key suffix;
3. finished tasks of these kinds get the `:legacy` suffix;
4. unfinished keys are rewritten with schedule_version 1.

Run with the worker and Beat stopped: step 2 may cancel a task in `processing`.
"""

import sqlalchemy as sa
from alembic import op

revision = "0011_schedule_version"
down_revision = "0010_regions_categories"
branch_labels = None
depends_on = None

_REMINDERS = "('t24_standard', 't2_standard')"
_KEYED = "('t24_standard', 't2_standard', 'label_finalise')"
_UNFINISHED = "('pending', 'retry_pending', 'processing')"
_FINISHED = "('succeeded', 'failed', 'cancelled')"
_REMINDER_VERSION = "ck_scheduled_tasks_reminder_version"
# Key fragments are bound values: a colon inside a SQL literal would be read as a parameter.
_FRAGMENTS = {"legacy": ":legacy", "sep": ":", "label": ":label_finalise:v"}
_LEGACY = "CAST(:legacy AS text)"
_SEP = "CAST(:sep AS text)"
_LABEL = "CAST(:label AS text)"


def _run(sql: str) -> None:
    op.get_bind().execute(sa.text(sql), _FRAGMENTS)


def _suffix_finished() -> None:
    _run(f"""
        UPDATE scheduled_tasks SET idempotency_key = idempotency_key || {_LEGACY}
        WHERE kind IN {_KEYED} AND status IN {_FINISHED}
            AND right(idempotency_key, 7) <> {_LEGACY}
    """)


def upgrade() -> None:
    op.add_column(
        "activities",
        sa.Column("schedule_version", sa.Integer(), nullable=False, server_default="1"),
    )
    op.create_check_constraint(
        "ck_activities_schedule_version", "activities", "schedule_version >= 1"
    )
    op.add_column("scheduled_tasks", sa.Column("rsvp_version", sa.Integer()))
    _run(f"""
        UPDATE scheduled_tasks AS task SET rsvp_version = CASE
            WHEN split_part(task.idempotency_key, {_SEP}, 3) ~ '^[0-9]+$'
            THEN split_part(task.idempotency_key, {_SEP}, 3)::int
            ELSE rsvp.version END
        FROM rsvps AS rsvp
        WHERE rsvp.id = task.rsvp_id AND task.kind IN {_REMINDERS}
    """)
    _run(f"""
        WITH ranked AS (
            SELECT id, row_number() OVER (
                PARTITION BY kind,
                    CASE WHEN kind = 'label_finalise' THEN activity_id ELSE rsvp_id END
                ORDER BY due_at DESC, id DESC
            ) AS position
            FROM scheduled_tasks
            WHERE kind IN {_KEYED} AND status IN {_UNFINISHED}
        )
        UPDATE scheduled_tasks AS task
        SET status = 'cancelled', locked_until = NULL,
            idempotency_key = task.idempotency_key || {_LEGACY}
        FROM ranked WHERE task.id = ranked.id AND ranked.position > 1
    """)
    _suffix_finished()
    _run(f"""
        UPDATE scheduled_tasks SET idempotency_key = concat(rsvp_id, {_SEP}, kind, {_SEP}, 1)
        WHERE kind IN {_REMINDERS} AND status IN {_UNFINISHED}
    """)
    _run(f"""
        UPDATE scheduled_tasks SET idempotency_key = concat(activity_id, {_LABEL}, 1)
        WHERE kind = 'label_finalise' AND status IN {_UNFINISHED}
    """)
    op.create_check_constraint(
        _REMINDER_VERSION,
        "scheduled_tasks",
        f"kind NOT IN {_REMINDERS} OR rsvp_version IS NOT NULL",
    )


def downgrade() -> None:
    op.drop_constraint(_REMINDER_VERSION, "scheduled_tasks", type_="check")
    _suffix_finished()
    _run(f"""
        UPDATE scheduled_tasks
        SET idempotency_key = concat(rsvp_id, {_SEP}, kind, {_SEP}, rsvp_version)
        WHERE kind IN {_REMINDERS} AND status IN {_UNFINISHED}
    """)
    _run(f"""
        UPDATE scheduled_tasks AS task
        SET idempotency_key = concat(task.activity_id, {_LABEL}, activity.version)
        FROM activities AS activity
        WHERE activity.id = task.activity_id
            AND task.kind = 'label_finalise' AND task.status IN {_UNFINISHED}
    """)
    op.drop_column("scheduled_tasks", "rsvp_version")
    op.drop_constraint("ck_activities_schedule_version", "activities", type_="check")
    op.drop_column("activities", "schedule_version")
