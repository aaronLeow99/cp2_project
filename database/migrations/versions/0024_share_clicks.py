"""Count activity share opens by day without collecting visitor identifiers."""

import sqlalchemy as sa
from alembic import op

revision = "0024_share_clicks"
down_revision = "0023_activity_invites"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "share_clicks",
        sa.Column("link_type", sa.String(16), primary_key=True),
        sa.Column("target_id", sa.Uuid(), primary_key=True),
        sa.Column("ref_user_id", sa.Uuid(), primary_key=True),
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("count", sa.Integer(), nullable=False),
        sa.CheckConstraint(
            "link_type IN ('activity', 'profile')", name="ck_share_clicks_link_type"
        ),
        sa.CheckConstraint("count > 0", name="ck_share_clicks_count"),
    )


def downgrade() -> None:
    op.drop_table("share_clicks")
