"""Attendance badges: the verified-attendance ledger, earned badges, and a link from a notice."""

import sqlalchemy as sa
from alembic import op

revision = "0032_attendance_badges"
down_revision = "0031_user_reminders"
branch_labels = None
depends_on = None

BADGE_CODES = (
    "attended_1",
    "attended_5",
    "attended_10",
    "attended_25",
    "attended_50",
    "category_5",
    "category_20",
)


def upgrade() -> None:
    op.create_table(
        "badge_attendance",
        sa.Column(
            "rsvp_id", sa.Uuid(), sa.ForeignKey("rsvps.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "activity_id",
            sa.Uuid(),
            sa.ForeignKey("activities.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("category_id", sa.Uuid(), sa.ForeignKey("categories.id"), nullable=False),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=False),
        # The sum of the activity's label versions when the row was written (a late, older event
        # must not overwrite a newer ledger).
        sa.Column("revision", sa.Integer(), nullable=False),
    )
    op.create_index("ix_badge_attendance_user", "badge_attendance", ["user_id", "category_id"])
    op.create_index("ix_badge_attendance_activity", "badge_attendance", ["activity_id"])
    op.create_table(
        "user_badges",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("badge_code", sa.String(16), nullable=False),
        sa.Column("category_id", sa.Uuid(), sa.ForeignKey("categories.id")),
        sa.Column("catalog_version", sa.String(16), nullable=False),
        sa.Column(
            "source_activity_id",
            sa.Uuid(),
            sa.ForeignKey("activities.id", ondelete="SET NULL"),
        ),
        sa.Column("awarded_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "badge_code IN (" + ", ".join(f"'{code}'" for code in BADGE_CODES) + ")",
            name="ck_user_badges_code",
        ),
        sa.CheckConstraint(
            "(badge_code LIKE 'category\\_%' ESCAPE '\\') = (category_id IS NOT NULL)",
            name="ck_user_badges_category",
        ),
    )
    # INV-26: one badge per user, code and category, whatever the number of events.
    op.execute(
        "ALTER TABLE user_badges ADD CONSTRAINT uq_user_badges "
        "UNIQUE NULLS NOT DISTINCT (user_id, badge_code, category_id)"
    )
    op.add_column(
        "notifications",
        sa.Column("badge_id", sa.Uuid(), sa.ForeignKey("user_badges.id", ondelete="CASCADE")),
    )


def downgrade() -> None:
    op.drop_column("notifications", "badge_id")
    op.drop_table("user_badges")
    op.drop_index("ix_badge_attendance_activity", table_name="badge_attendance")
    op.drop_index("ix_badge_attendance_user", table_name="badge_attendance")
    op.drop_table("badge_attendance")
