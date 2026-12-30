"""Track reminder versions and schedule upcoming reminders for existing bookings."""

import sqlalchemy as sa
from alembic import op

revision = "0008_standard_reminders"
down_revision = "0007_push_delivery"
branch_labels = None
depends_on = None

_VERSION_CONSTRAINT = "ck_notifications_reminder_version"


def upgrade() -> None:
    op.add_column("notifications", sa.Column("rsvp_version", sa.Integer()))
    op.create_check_constraint(
        _VERSION_CONSTRAINT,
        "notifications",
        "status <> 'queued' OR kind NOT IN ('t24_standard', 't2_standard') OR "
        "(rsvp_id IS NOT NULL AND rsvp_version IS NOT NULL AND rsvp_version > 0)",
    )
    op.execute("""
        INSERT INTO scheduled_tasks (id, kind, activity_id, rsvp_id, due_at, idempotency_key)
        SELECT gen_random_uuid(), reminder.kind, r.activity_id, r.id,
            lower(a.time_range) - reminder.lead_time,
            concat(r.id, ':', reminder.kind, ':', r.version)
        FROM rsvps AS r JOIN activities AS a ON a.id = r.activity_id
        CROSS JOIN (VALUES ('t24_standard', INTERVAL '24 hours'),
                           ('t2_standard', INTERVAL '2 hours')) AS reminder(kind, lead_time)
        WHERE r.status = 'confirmed' AND a.status = 'published'
            AND lower(a.time_range) - reminder.lead_time >= CURRENT_TIMESTAMP
        ON CONFLICT (idempotency_key) DO NOTHING
    """)


def downgrade() -> None:
    op.execute("""
        UPDATE notifications SET status = 'cancelled'
        WHERE status = 'queued' AND kind IN ('t24_standard', 't2_standard')
    """)
    op.drop_constraint(_VERSION_CONSTRAINT, "notifications", type_="check")
    op.drop_column("notifications", "rsvp_version")
