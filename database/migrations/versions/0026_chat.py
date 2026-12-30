"""Add REST chat storage and RSVP-derived membership boundaries."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0026_chat"
down_revision = "0025_activity_gear"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("rsvps", sa.Column("first_chat_access_at", sa.DateTime(timezone=True)))
    op.add_column(
        "rsvps",
        sa.Column(
            "cancelled_with_seat",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.execute("""
        UPDATE rsvps r
        SET first_chat_access_at = COALESCE(
          (SELECT min(h.created_at) FROM rsvp_status_history h
           WHERE h.rsvp_id = r.id AND h.to_status IN ('confirmed', 'offered')),
          r.confirmed_at, CASE WHEN r.status IN ('confirmed', 'offered') THEN r.queued_at END
        )
    """)
    op.create_table(
        "chat_messages",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "activity_id",
            sa.Uuid(),
            sa.ForeignKey("activities.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id")),
        sa.Column("kind", sa.String(12), nullable=False),
        sa.Column("client_message_id", sa.Uuid()),
        sa.Column("body", sa.String(1000), nullable=False),
        sa.Column("system_code", sa.String(40)),
        sa.Column("system_params", JSONB()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint(
            "(kind = 'text' AND user_id IS NOT NULL AND client_message_id IS NOT NULL "
            "AND char_length(body) >= 1 AND system_code IS NULL AND system_params IS NULL) OR "
            "(kind = 'system' AND user_id IS NULL AND client_message_id IS NULL "
            "AND system_code IS NOT NULL)",
            name="ck_chat_messages_kind",
        ),
        sa.UniqueConstraint("user_id", "client_message_id", name="uq_chat_messages_client"),
    )
    op.create_index(
        "ix_chat_messages_timeline",
        "chat_messages",
        ["activity_id", "created_at", "id"],
    )
    op.create_table(
        "chat_user_state",
        sa.Column(
            "activity_id",
            sa.Uuid(),
            sa.ForeignKey("activities.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "last_read_message_id",
            sa.Uuid(),
            sa.ForeignKey("chat_messages.id", ondelete="SET NULL"),
        ),
        sa.Column("muted_until", sa.DateTime(timezone=True)),
        sa.Column("archived_at", sa.DateTime(timezone=True)),
    )


def downgrade() -> None:
    op.drop_table("chat_user_state")
    op.drop_table("chat_messages")
    op.drop_column("rsvps", "cancelled_with_seat")
    op.drop_column("rsvps", "first_chat_access_at")
