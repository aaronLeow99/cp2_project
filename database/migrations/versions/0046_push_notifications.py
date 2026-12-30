"""Add the push switch to the user settings (ADR 0022 addendum, D-39).

One additive column. It is on for everyone, as the email switch is, and it stops only the push of
the reminders a person sets for themselves.
"""

import sqlalchemy as sa
from alembic import op

revision = "0046_push_notifications"
down_revision = "0045_activity_cover"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "user_settings",
        sa.Column("push_notifications", sa.Boolean(), nullable=False, server_default="true"),
    )


def downgrade() -> None:
    op.drop_column("user_settings", "push_notifications")
