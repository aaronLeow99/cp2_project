"""Add user_category_prefs: up to three pinned categories per user (system_design §6.1, T-W2.02).

Rows exist only for explicit pins. A user without rows gets default pins derived from their
onboarding interests when they are read (D-19), so nothing is backfilled here.
"""

import sqlalchemy as sa
from alembic import op

revision = "0015_category_prefs"
down_revision = "0014_activity_slug_search"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "user_category_prefs",
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("category_id", sa.Uuid(), primary_key=True),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        sa.ForeignKeyConstraint(
            ["category_id"], ["categories.id"], name="fk_user_category_prefs_category"
        ),
        sa.UniqueConstraint("user_id", "position", name="uq_user_category_prefs_position"),
        sa.CheckConstraint("position BETWEEN 1 AND 3", name="ck_user_category_prefs_position"),
    )


def downgrade() -> None:
    op.drop_table("user_category_prefs")
