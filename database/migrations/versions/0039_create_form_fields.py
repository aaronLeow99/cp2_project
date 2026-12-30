"""Add optional activity form fields and preserve addresses across venue edits."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY

revision = "0039_create_form_fields"
down_revision = "0038_legacy_access_revocation"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("activities", sa.Column("meeting_point", sa.Text()))
    op.add_column(
        "activities", sa.Column("tags", ARRAY(sa.String(32)), nullable=False, server_default="{}")
    )
    op.add_column("venues", sa.Column("superseded_at", sa.DateTime(timezone=True)))
    op.drop_index("uq_venues_creator_area_name", table_name="venues")
    op.create_index(
        "uq_venues_creator_area_name",
        "venues",
        ["created_by", "area_id", sa.text("lower(name)")],
        unique=True,
        postgresql_where=sa.text("superseded_at IS NULL"),
    )


def downgrade() -> None:
    # PostgreSQL refuses to restore the old constraint after an address
    # replacement. Keep all venue rows and their activity references.
    op.drop_index("uq_venues_creator_area_name", table_name="venues")
    op.create_index(
        "uq_venues_creator_area_name",
        "venues",
        ["created_by", "area_id", sa.text("lower(name)")],
        unique=True,
    )
    op.drop_column("venues", "superseded_at")
    op.drop_column("activities", "tags")
    op.drop_column("activities", "meeting_point")
