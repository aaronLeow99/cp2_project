"""Let a deleted account stay as a row with no personal data (ADR 0028).

The email can then register again, and the address of a venue the person entered can be removed.
Nothing that exists is changed.
"""

import sqlalchemy as sa
from alembic import op

revision = "0042_account_deletion"
down_revision = "0041_profile_location"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for column in ("email", "password_hash", "display_name"):
        op.alter_column("users", column, nullable=True)
    op.add_column("users", sa.Column("deleted_at", sa.DateTime(timezone=True)))
    op.add_column("users", sa.Column("cleanup_finished_at", sa.DateTime(timezone=True)))
    op.create_check_constraint(
        "ck_users_deleted_at",
        "users",
        "(account_status = 'deleted') = (deleted_at IS NOT NULL)"
        " AND (cleanup_finished_at IS NULL OR deleted_at IS NOT NULL)",
    )
    op.create_check_constraint(
        "ck_users_personal_data",
        "users",
        "CASE WHEN account_status = 'deleted' THEN num_nonnulls(email, password_hash,"
        " display_name, username, username_changed_at, email_verified_at, bio, avatar_media_id,"
        " banner_media_id, home_area_id, profile_location_id, home_point) = 0"
        " ELSE num_nonnulls(email, password_hash, display_name) = 3 END",
    )
    op.alter_column("venues", "address", nullable=True)
    op.create_check_constraint(
        "ck_venues_address", "venues", "address IS NOT NULL OR superseded_at IS NOT NULL"
    )


def downgrade() -> None:
    connection = op.get_bind()
    lost = connection.scalar(
        sa.text(
            "SELECT EXISTS (SELECT 1 FROM users WHERE account_status = 'deleted')"
            " OR EXISTS (SELECT 1 FROM venues WHERE address IS NULL)"
        )
    )
    if lost:
        raise RuntimeError("A deleted account has no email to go back to; restore a backup instead")
    op.drop_constraint("ck_venues_address", "venues", type_="check")
    op.alter_column("venues", "address", nullable=False)
    op.drop_constraint("ck_users_personal_data", "users", type_="check")
    op.drop_constraint("ck_users_deleted_at", "users", type_="check")
    op.drop_column("users", "cleanup_finished_at")
    op.drop_column("users", "deleted_at")
    for column in ("email", "password_hash", "display_name"):
        op.alter_column("users", column, nullable=False)
