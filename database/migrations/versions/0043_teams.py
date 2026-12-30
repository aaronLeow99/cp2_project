"""The switch for teams and the teams a host confirms (ADR 0030). No existing row changes."""

import sqlalchemy as sa
from alembic import op

revision = "0043_teams"
down_revision = "0042_account_deletion"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "activities",
        sa.Column("teams_enabled", sa.Boolean(), server_default="false", nullable=False),
    )
    op.create_table(
        "team_formations",
        sa.Column(
            "activity_id",
            sa.Uuid(),
            sa.ForeignKey("activities.id", name="fk_team_formations_activity", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("team_count", sa.SmallInteger(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("team_count >= 2", name="ck_team_formations_team_count"),
        sa.CheckConstraint("version >= 1", name="ck_team_formations_version"),
    )
    op.create_table(
        "team_members",
        sa.Column(
            "activity_id",
            sa.Uuid(),
            sa.ForeignKey(
                "team_formations.activity_id", name="fk_team_members_formation", ondelete="CASCADE"
            ),
            primary_key=True,
        ),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", name="fk_team_members_user"),
            primary_key=True,
        ),
        sa.Column("team_no", sa.SmallInteger(), nullable=False),
        sa.CheckConstraint("team_no >= 1", name="ck_team_members_team_no"),
    )
    op.create_index("ix_team_members_user", "team_members", ["user_id"])


def downgrade() -> None:
    op.drop_table("team_members")
    op.drop_table("team_formations")
    op.drop_column("activities", "teams_enabled")
