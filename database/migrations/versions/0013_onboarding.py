"""Add onboarding fields, user_settings and username_history (system_design §6.1, T-W1.06).

`users.username` stays NULL until the user onboards on the web (existing users and Android
sign-ups too). `user_settings` is created empty: T-W1.07 writes a row on the first change.
`username_history` is filled by username changes (T-W6.05).
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0013_onboarding"
down_revision = "0012_email_verification"
branch_labels = None
depends_on = None

USERNAME_PATTERN = "'^[a-z0-9_]{3,20}$'"


def upgrade() -> None:
    op.add_column("users", sa.Column("username", sa.String(20), unique=True))
    op.add_column("users", sa.Column("username_changed_at", sa.DateTime(timezone=True)))
    op.add_column("users", sa.Column("bio", sa.String(160)))
    op.add_column(
        "users",
        sa.Column(
            "home_area_id", sa.Uuid(), sa.ForeignKey("regions.id", name="fk_users_home_area")
        ),
    )
    op.create_check_constraint(
        "ck_users_username_format", "users", f"username ~ {USERNAME_PATTERN}"
    )

    op.create_table(
        "user_settings",
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("locale", sa.String(5), nullable=False, server_default="en"),
        sa.Column("theme", sa.String(6), nullable=False, server_default="system"),
        sa.Column("profile_visibility", sa.String(8), nullable=False, server_default="everyone"),
        sa.Column("invite_policy", sa.String(10), nullable=False, server_default="everyone"),
        sa.Column("email_notifications", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column(
            "extra_reminder_offsets",
            postgresql.ARRAY(sa.Integer()),
            nullable=False,
            server_default="{}",
        ),
        sa.CheckConstraint("locale IN ('en', 'zh-CN', 'ms')", name="ck_user_settings_locale"),
        sa.CheckConstraint("theme IN ('system', 'light', 'dark')", name="ck_user_settings_theme"),
        sa.CheckConstraint(
            "profile_visibility IN ('everyone', 'members', 'private')",
            name="ck_user_settings_profile_visibility",
        ),
        sa.CheckConstraint(
            "invite_policy IN ('everyone', 'played_with', 'nobody')",
            name="ck_user_settings_invite_policy",
        ),
        sa.CheckConstraint(
            "extra_reminder_offsets <@ ARRAY[30, 60, 180]",
            name="ck_user_settings_reminder_offsets",
        ),
    )

    op.create_table(
        "username_history",
        sa.Column("old_username", sa.String(20), primary_key=True),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "changed_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.CheckConstraint(f"old_username ~ {USERNAME_PATTERN}", name="ck_username_history_format"),
    )
    op.create_index("ix_username_history_user", "username_history", ["user_id"])


def downgrade() -> None:
    op.drop_table("username_history")
    op.drop_table("user_settings")
    op.drop_constraint("ck_users_username_format", "users")
    op.drop_column("users", "home_area_id")
    op.drop_column("users", "bio")
    op.drop_column("users", "username_changed_at")
    op.drop_column("users", "username")
