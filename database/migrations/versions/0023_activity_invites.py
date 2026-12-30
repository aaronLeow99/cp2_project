"""Add host invitations and track their first use per account."""

import sqlalchemy as sa
from alembic import op

revision = "0023_activity_invites"
down_revision = "0022_activity_cancellation"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "activities",
        sa.Column("opened_to_public", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_index(
        "ix_activities_opened_to_public",
        "activities",
        ["category_id"],
        postgresql_where=sa.text("opened_to_public"),
    )
    op.create_table(
        "activity_invites",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "activity_id",
            sa.Uuid(),
            sa.ForeignKey("activities.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("token_hash", sa.String(64), unique=True, nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True)),
        sa.Column("max_uses", sa.Integer()),
        sa.Column("use_count", sa.Integer(), server_default="0", nullable=False),
        sa.CheckConstraint("max_uses IS NULL OR max_uses > 0", name="ck_invite_max_uses"),
        sa.CheckConstraint(
            "use_count >= 0 AND (max_uses IS NULL OR use_count <= max_uses)",
            name="ck_invite_use_count",
        ),
    )
    op.create_index("ix_activity_invites_activity", "activity_invites", ["activity_id", "id"])
    op.create_table(
        "activity_invite_redemptions",
        sa.Column(
            "invite_id",
            sa.Uuid(),
            sa.ForeignKey("activity_invites.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
        ),
    )
    op.add_column("rsvps", sa.Column("invite_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_rsvps_invite", "rsvps", "activity_invites", ["invite_id"], ["id"], ondelete="SET NULL"
    )


def downgrade() -> None:
    op.drop_constraint("fk_rsvps_invite", "rsvps", type_="foreignkey")
    op.drop_column("rsvps", "invite_id")
    op.drop_table("activity_invite_redemptions")
    op.drop_index("ix_activity_invites_activity", table_name="activity_invites")
    op.drop_table("activity_invites")
    op.drop_index("ix_activities_opened_to_public", table_name="activities")
    op.drop_column("activities", "opened_to_public")
