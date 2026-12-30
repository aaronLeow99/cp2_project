"""Add audit_logs and activities.taken_down_at for the owner's server commands (T-W8.05).

Both are additive. An audit row holds ids and counts only, never a name, an email or a title
(INV-16). `actor_id` stays empty for a server command: the owner on the server has no account.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0047_server_commands"
down_revision = "0046_push_notifications"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "audit_logs",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("users.id", name="fk_audit_logs_actor")),
        sa.Column("action", sa.String(48), nullable=False),
        sa.Column("entity_type", sa.String(16), nullable=False),
        sa.Column("entity_id", sa.Uuid(), nullable=False),
        sa.Column("request_id", sa.String(64), nullable=False),
        sa.Column("metadata", postgresql.JSONB(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
    )
    op.add_column("activities", sa.Column("taken_down_at", sa.DateTime(timezone=True)))


def downgrade() -> None:
    op.drop_column("activities", "taken_down_at")
    op.drop_table("audit_logs")
