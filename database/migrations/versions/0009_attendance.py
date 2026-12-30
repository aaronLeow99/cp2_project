"""Store versioned attendance labels and schedule label finalisation."""

import sqlalchemy as sa
from alembic import op

revision = "0009_attendance"
down_revision = "0008_standard_reminders"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "attendance_events",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("rsvp_id", sa.Uuid(), sa.ForeignKey("rsvps.id"), nullable=False),
        sa.Column("event_type", sa.String(20), nullable=False),
        sa.Column("distance_m", sa.Float()),
        sa.Column("accuracy_m", sa.Float()),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("users.id")),
        sa.Column("correction_reason", sa.Text()),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "event_type IN ('checkin_qr','checkin_gps','verified_present',"
            "'verified_absent','correction')",
            name="ck_attendance_events_type",
        ),
        sa.CheckConstraint(
            "event_type <> 'correction' OR (actor_id IS NOT NULL AND "
            "correction_reason IS NOT NULL AND length(trim(correction_reason)) > 0)",
            name="ck_attendance_events_correction",
        ),
    )
    op.create_index(
        "ix_attendance_events_rsvp_time", "attendance_events", ["rsvp_id", "recorded_at"]
    )
    op.create_table(
        "attendance_labels",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("rsvp_id", sa.Uuid(), sa.ForeignKey("rsvps.id"), nullable=False),
        sa.Column("label", sa.String(16), nullable=False),
        sa.Column("label_version", sa.Integer(), nullable=False),
        sa.Column("source", sa.String(16), nullable=False),
        sa.Column("verified_by", sa.Uuid(), sa.ForeignKey("users.id")),
        sa.Column("verified_at", sa.DateTime(timezone=True)),
        sa.Column("supersedes_id", sa.Uuid()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("rsvp_id", "label_version", name="uq_attendance_labels_version"),
        sa.UniqueConstraint("rsvp_id", "id", name="uq_attendance_labels_rsvp_id"),
        sa.UniqueConstraint("supersedes_id", name="uq_attendance_labels_successor"),
        sa.ForeignKeyConstraint(
            ["rsvp_id", "supersedes_id"], ["attendance_labels.rsvp_id", "attendance_labels.id"]
        ),
        sa.CheckConstraint(
            "label IN ('attended','no_show','unknown','excused','not_applicable')",
            name="ck_attendance_labels_label",
        ),
        sa.CheckConstraint(
            "source IN ('checkin','organiser','timeout','system')",
            name="ck_attendance_labels_source",
        ),
        sa.CheckConstraint(
            "(label_version = 1 AND supersedes_id IS NULL) OR "
            "(label_version > 1 AND supersedes_id IS NOT NULL AND supersedes_id <> id)",
            name="ck_attendance_labels_predecessor",
        ),
    )
    op.execute("""
        INSERT INTO scheduled_tasks (id, kind, activity_id, due_at, idempotency_key)
        SELECT gen_random_uuid(), 'label_finalise', id,
            upper(time_range) + INTERVAL '24 hours', concat(id, ':label_finalise:v', version)
        FROM activities WHERE status = 'published'
        ON CONFLICT (idempotency_key) DO NOTHING
    """)
    op.execute("""
        INSERT INTO attendance_labels (id, rsvp_id, label, label_version, source, created_at)
        SELECT gen_random_uuid(), r.id, 'not_applicable', 1, 'system',
            coalesce(a.cancelled_at, CURRENT_TIMESTAMP)
        FROM rsvps AS r JOIN activities AS a ON a.id = r.activity_id
        WHERE a.status = 'cancelled'
    """)
    op.execute("""
        UPDATE rsvps SET attendance_status = 'not_applicable'
        FROM activities WHERE rsvps.activity_id = activities.id AND activities.status = 'cancelled'
    """)


def downgrade() -> None:
    op.execute(
        "UPDATE rsvps SET attendance_status = 'pending' WHERE attendance_status <> 'pending'"
    )
    op.execute("DELETE FROM scheduled_tasks WHERE kind = 'label_finalise'")
    op.drop_table("attendance_labels")
    op.drop_table("attendance_events")
