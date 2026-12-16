"""Add activity visibility, payment instructions and organiser seats (T-W3.01)."""

import sqlalchemy as sa
from alembic import op

revision = "0019_activity_publish"
down_revision = "0018_creator_venues"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "activities",
        sa.Column("visibility", sa.String(16), server_default="public", nullable=False),
    )
    op.create_check_constraint(
        "ck_activities_visibility",
        "activities",
        "visibility IN ('public', 'unlisted', 'invite_only')",
    )
    op.add_column("activities", sa.Column("payment_note", sa.Text()))
    op.add_column(
        "rsvps", sa.Column("is_organiser", sa.Boolean(), server_default=sa.false(), nullable=False)
    )
    # A booking is a host seat exactly when the booker hosts the activity (owner, 2026-12-17):
    # the host never appears on their own attendance list or in RQ2 data (INV-26).
    op.execute(
        """
        UPDATE rsvps AS r SET is_organiser = true
        FROM activities AS a
        WHERE r.activity_id = a.id AND r.user_id = a.organiser_id
        """
    )


def downgrade() -> None:
    op.drop_column("rsvps", "is_organiser")
    op.drop_column("activities", "payment_note")
    op.drop_constraint("ck_activities_visibility", "activities", type_="check")
    op.drop_column("activities", "visibility")
