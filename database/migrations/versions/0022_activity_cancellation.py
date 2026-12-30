"""Store cancellation notes and distinguish cancellations after the start."""

import sqlalchemy as sa
from alembic import op

revision = "0022_activity_cancellation"
down_revision = "0021_activity_create_key"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("activities", sa.Column("cancellation_reason", sa.Text(), nullable=True))
    op.add_column(
        "activities",
        sa.Column("cancelled_after_start", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.execute(
        "UPDATE activities SET cancelled_after_start = true WHERE cancelled_at >= lower(time_range)"
    )


def downgrade() -> None:
    op.drop_column("activities", "cancelled_after_start")
    op.drop_column("activities", "cancellation_reason")
