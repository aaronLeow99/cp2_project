"""Add device registrations and durable push notification delivery state."""

import sqlalchemy as sa
from alembic import op

revision = "0007_push_delivery"
down_revision = "0006_rsvp_transactions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "device_tokens",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("expo_token", sa.String(255), unique=True, nullable=False),
        sa.Column("push_capable", sa.Boolean(), nullable=False),
        sa.Column("generation", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("generation >= 1", name="ck_device_tokens_generation"),
    )
    op.create_index("ix_device_tokens_user", "device_tokens", ["user_id"])
    op.create_table(
        "notifications",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("activity_id", sa.Uuid(), sa.ForeignKey("activities.id"), nullable=False),
        sa.Column("rsvp_id", sa.Uuid(), sa.ForeignKey("rsvps.id")),
        sa.Column("device_id", sa.Uuid(), sa.ForeignKey("device_tokens.id"), nullable=False),
        sa.Column("device_generation", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(48), nullable=False),
        sa.Column("channel", sa.String(16), nullable=False, server_default="push"),
        sa.Column("idempotency_key", sa.Text(), unique=True, nullable=False),
        sa.Column("status", sa.String(24), nullable=False, server_default="queued"),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("provider_ticket_id", sa.String(128)),
        sa.Column("receipt_status", sa.String(32)),
        sa.Column("last_error", sa.String(64)),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("submitted_at", sa.DateTime(timezone=True)),
        sa.Column("receipt_at", sa.DateTime(timezone=True)),
        sa.Column("opened_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint(
            "status IN ('queued','submitted','provider_accepted','failed','cancelled')",
            name="ck_notifications_status",
        ),
        sa.CheckConstraint("channel IN ('push','email')", name="ck_notifications_channel"),
    )


def downgrade() -> None:
    op.drop_table("notifications")
    op.drop_table("device_tokens")
