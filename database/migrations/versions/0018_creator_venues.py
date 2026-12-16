"""Scope venue names to their creator.

Legacy venues inherit the host of the earliest activity referencing them, ordered by
activity creation timestamp and UUID to break ties. Unreferenced legacy venues remain
ownerless: no user can discover or reuse them through the creator permission.
"""

import sqlalchemy as sa
from alembic import op

revision = "0018_creator_venues"
down_revision = "0017_recommendation_reuse"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "venues",
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("users.id", name="fk_venues_creator")),
    )
    op.execute(
        """
        UPDATE venues AS v SET created_by = first_use.organiser_id
        FROM (
            SELECT DISTINCT ON (venue_id) venue_id, organiser_id
            FROM activities ORDER BY venue_id, created_at, id
        ) AS first_use WHERE first_use.venue_id = v.id
        """
    )
    op.drop_index("uq_venues_area_name", table_name="venues")
    op.create_index(
        "uq_venues_creator_area_name",
        "venues",
        ["created_by", "area_id", sa.text("lower(name)")],
        unique=True,
    )


def downgrade() -> None:
    # PostgreSQL will refuse a downgrade if independent creators now have homonyms.
    # Never merge or discard their private addresses to restore the old constraint.
    op.create_index(
        "uq_venues_area_name",
        "venues",
        ["area_id", sa.text("lower(name)")],
        unique=True,
    )
    op.drop_index("uq_venues_creator_area_name", table_name="venues")
    op.drop_column("venues", "created_by")
