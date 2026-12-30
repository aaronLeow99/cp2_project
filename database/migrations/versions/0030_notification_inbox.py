"""Index the in-app inbox (T-W5.02).

`GET /notifications` reads one user's in-app rows that are not research snapshots, newest first,
and counts the unread ones. No new column: `opened_at` is the read time.
"""

from alembic import op

revision = "0030_notification_inbox"
down_revision = "0029_notification_channels"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE INDEX ix_notifications_inbox
        ON notifications (user_id, created_at DESC, id DESC)
        WHERE channel = 'in_app' AND research_snapshot_at IS NULL
    """)


def downgrade() -> None:
    op.execute("DROP INDEX ix_notifications_inbox")
