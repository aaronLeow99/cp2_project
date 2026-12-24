"""Add the optional profile location: a region id, never coordinates (ADR 0027, INV-16).

Home areas are not copied: people gave them to find activities, and the location is their choice.
"""

import sqlalchemy as sa
from alembic import op

revision = "0041_profile_location"
down_revision = "0040_browse_region"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("profile_location_id", sa.Uuid()))
    op.create_foreign_key(
        "fk_users_profile_location",
        "users",
        "regions",
        ["profile_location_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("fk_users_profile_location", "users", type_="foreignkey")
    op.drop_column("users", "profile_location_id")
