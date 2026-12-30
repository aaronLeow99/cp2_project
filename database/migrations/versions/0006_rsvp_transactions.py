"""Add durable writes required by RSVP transactions."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0006_rsvp_transactions"
down_revision = "0005_rsvps"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "rsvp_request_receipts",
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("operation", sa.String(8), primary_key=True),
        sa.Column("key", sa.String(128), primary_key=True),
        sa.Column("target_id", sa.Uuid(), nullable=False),
        sa.Column("target_version", sa.Integer(), nullable=False),
        sa.Column("response", JSONB(none_as_null=True)),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.CheckConstraint(
            "operation IN ('join', 'accept')", name="ck_rsvp_receipt_operation"
        ),
    )
    op.create_table(
        "scheduled_tasks",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("kind", sa.String(32), nullable=False),
        sa.Column(
            "activity_id", sa.Uuid(), sa.ForeignKey("activities.id"), nullable=False
        ),
        sa.Column("rsvp_id", sa.Uuid(), sa.ForeignKey("rsvps.id")),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("idempotency_key", sa.Text(), nullable=False, unique=True),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("next_attempt_at", sa.DateTime(timezone=True)),
        sa.Column("locked_until", sa.DateTime(timezone=True)),
        sa.Column("last_error", sa.Text()),
        sa.Column("processed_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint(
            "status IN ('pending','processing','succeeded','retry_pending','failed','cancelled')",
            name="ck_scheduled_tasks_status",
        ),
    )
    op.create_index(
        "ix_scheduled_tasks_due",
        "scheduled_tasks",
        [sa.text("coalesce(next_attempt_at, due_at)")],
        postgresql_where=sa.text("status IN ('pending','retry_pending')"),
    )
    op.create_table(
        "outbox_events",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("event_type", sa.String(64), nullable=False),
        sa.Column("event_version", sa.Integer(), nullable=False),
        sa.Column("aggregate_type", sa.String(32), nullable=False),
        sa.Column("aggregate_id", sa.Uuid(), nullable=False),
        sa.Column("payload", JSONB(), nullable=False),
        sa.Column("correlation_id", sa.String(64), nullable=False),
        sa.Column("idempotency_key", sa.Text(), nullable=False, unique=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "available_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("locked_until", sa.DateTime(timezone=True)),
        sa.Column("published_at", sa.DateTime(timezone=True)),
        sa.Column("last_error", sa.Text()),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.CheckConstraint(
            "status IN ('pending','processing','published','retry_pending','failed')",
            name="ck_outbox_events_status",
        ),
    )
    op.create_index(
        "ix_outbox_events_available",
        "outbox_events",
        ["available_at"],
        postgresql_where=sa.text("status IN ('pending','retry_pending')"),
    )


def downgrade() -> None:
    op.drop_table("outbox_events")
    op.drop_table("scheduled_tasks")
    op.drop_table("rsvp_request_receipts")
