"""Store booking reminder choices and the delivery offset."""

import sqlalchemy as sa
from alembic import op

revision = "0031_user_reminders"
down_revision = "0030_notification_inbox"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "rsvp_reminders",
        sa.Column(
            "rsvp_id",
            sa.Uuid(),
            sa.ForeignKey("rsvps.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("offset_minutes", sa.Integer(), primary_key=True),
        sa.CheckConstraint("offset_minutes IN (30, 60, 180)", name="ck_rsvp_reminders_offset"),
    )
    op.add_column("notifications", sa.Column("reminder_offset_minutes", sa.Integer()))
    op.create_check_constraint(
        "ck_notifications_user_reminder",
        "notifications",
        "(kind <> 'user_reminder' AND reminder_offset_minutes IS NULL) OR "
        "(kind = 'user_reminder' AND reminder_offset_minutes IS NOT NULL "
        "AND reminder_offset_minutes IN (30, 60, 180) AND rsvp_id IS NOT NULL "
        "AND rsvp_version IS NOT NULL AND rsvp_version >= 1 "
        "AND schedule_version IS NOT NULL AND schedule_version >= 1)",
    )


def downgrade() -> None:
    op.execute(
        "UPDATE scheduled_tasks SET status = 'cancelled' WHERE kind = 'user_reminder' "
        "AND status IN ('pending', 'processing', 'retry_pending')"
    )
    op.execute(
        "UPDATE notifications SET status = 'cancelled' "
        "WHERE kind = 'user_reminder' AND status = 'queued'"
    )
    op.drop_constraint("ck_notifications_user_reminder", "notifications", type_="check")
    op.drop_column("notifications", "reminder_offset_minutes")
    op.drop_table("rsvp_reminders")
