"""Add RSVPs, status history and the participant time overlap constraint."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import TSTZRANGE, ExcludeConstraint

revision = "0005_rsvps"
down_revision = "0004_activities"
branch_labels = None
depends_on = None

_RSVP_STATUSES = "('waitlisted', 'offered', 'confirmed', 'cancelled', 'expired', 'withdrawn')"


def upgrade() -> None:
    op.create_table(
        "rsvps",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("activity_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("attendance_status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("time_range", TSTZRANGE(), nullable=False),
        sa.Column(
            "queued_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("confirmed_at", sa.DateTime(timezone=True)),
        sa.Column("offer_expires_at", sa.DateTime(timezone=True)),
        sa.Column("cancelled_at", sa.DateTime(timezone=True)),
        sa.Column("cancellation_reason", sa.Text()),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.ForeignKeyConstraint(["activity_id"], ["activities.id"], name="fk_rsvps_activity"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_rsvps_user"),
        sa.UniqueConstraint("activity_id", "user_id", name="uq_rsvps_activity_user"),
        ExcludeConstraint(
            ("user_id", "="),
            ("time_range", "&&"),
            where=sa.text("status IN ('confirmed', 'offered')"),
            name="ex_rsvps_user_time_range",
        ),
        sa.CheckConstraint(f"status IN {_RSVP_STATUSES}", name="ck_rsvps_status"),
        sa.CheckConstraint(
            "attendance_status IN ('pending', 'attended', 'no_show', 'unknown', "
            "'excused', 'not_applicable')",
            name="ck_rsvps_attendance_status",
        ),
        sa.CheckConstraint(
            "NOT isempty(time_range) AND NOT lower_inf(time_range) AND NOT upper_inf(time_range) "
            "AND isfinite(lower(time_range)) AND isfinite(upper(time_range)) "
            "AND lower_inc(time_range) AND NOT upper_inc(time_range)",
            name="ck_rsvps_time_range",
        ),
        sa.CheckConstraint(
            "status <> 'offered' OR offer_expires_at IS NOT NULL", name="ck_rsvps_offer_expiry"
        ),
        sa.CheckConstraint("version >= 1", name="ck_rsvps_version"),
    )
    op.create_index(
        "ix_rsvps_activity_status_queued", "rsvps", ["activity_id", "status", "queued_at"]
    )
    op.create_index("ix_rsvps_user_status", "rsvps", ["user_id", "status"])

    op.create_table(
        "rsvp_status_history",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("rsvp_id", sa.Uuid(), nullable=False),
        sa.Column("from_status", sa.String(16)),
        sa.Column("to_status", sa.String(16), nullable=False),
        sa.Column("reason", sa.Text()),
        sa.Column("actor_id", sa.Uuid()),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.ForeignKeyConstraint(["rsvp_id"], ["rsvps.id"], name="fk_rsvp_history_rsvp"),
        sa.ForeignKeyConstraint(["actor_id"], ["users.id"], name="fk_rsvp_history_actor"),
        sa.CheckConstraint(f"from_status IN {_RSVP_STATUSES}", name="ck_rsvp_history_from_status"),
        sa.CheckConstraint(f"to_status IN {_RSVP_STATUSES}", name="ck_rsvp_history_to_status"),
    )


def downgrade() -> None:
    op.drop_table("rsvp_status_history")
    op.drop_table("rsvps")
