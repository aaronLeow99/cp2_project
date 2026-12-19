"""Let notifications reach web users by email and in the app (T-W5.01, ADR 0022).

A notification row no longer needs a device: `push` rows keep theirs (the new check), `email` and
`in_app` rows have none. `schedule_version` lets a reminder be re-checked against the activity
schedule just before it is sent, and `research_snapshot_at` marks a row kept past retention for a
user with research consent (O1).
"""

import sqlalchemy as sa
from alembic import op

revision = "0029_notification_channels"
down_revision = "0028_chat_polls"
branch_labels = None
depends_on = None

_STATUSES = "'queued','submitted','provider_accepted','failed','cancelled'"


def upgrade() -> None:
    op.alter_column("notifications", "device_id", nullable=True)
    op.alter_column("notifications", "device_generation", nullable=True)
    op.add_column("notifications", sa.Column("schedule_version", sa.Integer()))
    op.add_column("notifications", sa.Column("research_snapshot_at", sa.DateTime(timezone=True)))
    op.drop_constraint("ck_notifications_channel", "notifications", type_="check")
    op.create_check_constraint(
        "ck_notifications_channel", "notifications", "channel IN ('push','email','in_app')"
    )
    op.drop_constraint("ck_notifications_status", "notifications", type_="check")
    op.create_check_constraint(
        "ck_notifications_status", "notifications", f"status IN ({_STATUSES},'delivered')"
    )
    op.create_check_constraint(
        "ck_notifications_push_device",
        "notifications",
        "channel <> 'push' OR (device_id IS NOT NULL AND device_generation IS NOT NULL)",
    )
    # Reminders already waiting are checked against the schedule they were made for.
    op.execute("""
        UPDATE notifications SET schedule_version = activities.schedule_version
        FROM activities
        WHERE activities.id = notifications.activity_id AND notifications.status = 'queued'
            AND notifications.kind IN ('t24_standard', 't2_standard')
    """)
    op.create_index("ix_notifications_activity", "notifications", ["activity_id"])
    op.create_index("ix_notifications_user_created", "notifications", ["user_id", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_notifications_user_created", table_name="notifications")
    op.drop_index("ix_notifications_activity", table_name="notifications")
    op.execute("DELETE FROM outbox_events WHERE event_type = 'notification.deliver'")
    op.execute("DELETE FROM notifications WHERE channel <> 'push'")
    op.drop_constraint("ck_notifications_push_device", "notifications", type_="check")
    op.drop_constraint("ck_notifications_status", "notifications", type_="check")
    op.create_check_constraint(
        "ck_notifications_status", "notifications", f"status IN ({_STATUSES})"
    )
    op.drop_constraint("ck_notifications_channel", "notifications", type_="check")
    op.create_check_constraint(
        "ck_notifications_channel", "notifications", "channel IN ('push','email')"
    )
    op.drop_column("notifications", "research_snapshot_at")
    op.drop_column("notifications", "schedule_version")
    op.alter_column("notifications", "device_generation", nullable=False)
    op.alter_column("notifications", "device_id", nullable=False)
