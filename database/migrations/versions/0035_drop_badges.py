"""Drop attendance badges (ADR 0026 decision 5, PR 4).

Upgrade deletes the in-app badge notices (`badge_awarded`) and the outbox events that only the
badges read (`attendance.verified`, `badge.awarded`, and `notification.created` for those
notices), logs how many rows each step deleted, then drops `notifications.badge_id`,
`user_badges` and `badge_attendance`. Attendance labels and events are not touched.

Downgrade recreates only the structure, as migration 0032 made it, with no rows: restore earned
badges, the ledger and the notices from the backup taken before the upgrade (`pnpm db:backup`).
"""

import logging

import sqlalchemy as sa
from alembic import op

revision = "0035_drop_badges"
down_revision = "0034_drop_user_roles"
branch_labels = None
depends_on = None

log = logging.getLogger("alembic.runtime.migration")

BADGE_CODES = (
    "attended_1",
    "attended_5",
    "attended_10",
    "attended_25",
    "attended_50",
    "category_5",
    "category_20",
)


def _delete(label: str, statement: str) -> None:
    deleted = op.get_bind().execute(sa.text(statement)).rowcount
    log.info("0035: deleted %s %s", deleted, label)


def upgrade() -> None:
    _delete(
        "notification.created events for badge notices",
        "DELETE FROM outbox_events WHERE aggregate_type = 'notification' AND aggregate_id IN "
        "(SELECT id FROM notifications WHERE kind = 'badge_awarded' OR badge_id IS NOT NULL)",
    )
    _delete(
        "badge notices",
        "DELETE FROM notifications WHERE kind = 'badge_awarded' OR badge_id IS NOT NULL",
    )
    _delete(
        "attendance.verified and badge.awarded events",
        "DELETE FROM outbox_events WHERE event_type IN ('attendance.verified', 'badge.awarded')",
    )
    op.drop_column("notifications", "badge_id")
    op.drop_table("user_badges")
    op.drop_table("badge_attendance")


def downgrade() -> None:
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
    op.execute(
        "ALTER TABLE user_badges ADD CONSTRAINT uq_user_badges "
        "UNIQUE NULLS NOT DISTINCT (user_id, badge_code, category_id)"
    )
    op.add_column(
        "notifications",
        sa.Column("badge_id", sa.Uuid(), sa.ForeignKey("user_badges.id", ondelete="CASCADE")),
    )
