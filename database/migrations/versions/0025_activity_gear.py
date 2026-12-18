"""Add activity gear items, personal checks and exclusive shared claims."""

import sqlalchemy as sa
from alembic import op

revision = "0025_activity_gear"
down_revision = "0024_share_clicks"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "gear_items",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "activity_id",
            sa.Uuid(),
            sa.ForeignKey("activities.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(8), nullable=False),
        sa.Column("label", sa.String(60), nullable=False),
        sa.Column("label_key", sa.String(collation="C"), nullable=False),
        sa.Column("label_version", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("kind IN ('personal', 'shared')", name="ck_gear_items_kind"),
        sa.CheckConstraint("char_length(label) BETWEEN 1 AND 60", name="ck_gear_items_label"),
        sa.CheckConstraint("label_version > 0", name="ck_gear_items_version"),
        sa.UniqueConstraint("activity_id", "label_key", name="uq_gear_items_name"),
    )
    op.create_table(
        "gear_checks",
        sa.Column(
            "item_id",
            sa.Uuid(),
            sa.ForeignKey("gear_items.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "gear_claims",
        sa.Column(
            "item_id",
            sa.Uuid(),
            sa.ForeignKey("gear_items.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("claimed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("seen_label_version", sa.Integer(), nullable=False),
        sa.CheckConstraint("seen_label_version > 0", name="ck_gear_claims_seen_version"),
    )


def downgrade() -> None:
    op.drop_table("gear_claims")
    op.drop_table("gear_checks")
    op.drop_table("gear_items")
