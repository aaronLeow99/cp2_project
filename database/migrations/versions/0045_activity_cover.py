"""Add optional activity cover photos (ADR 0031).

Widens media_files.kind to VARCHAR(16), allows 1600x900 cover rows, and adds
nullable activities.cover_media_id with a partial unique index.
"""

import sqlalchemy as sa
from alembic import op

revision = "0045_activity_cover"
down_revision = "0044_team_results"
branch_labels = None
depends_on = None

_OLD_DIMENSIONS = (
    "(kind = 'avatar' AND width = 400 AND height = 400) OR "
    "(kind = 'banner' AND width = 1500 AND height = 500)"
)
_NEW_DIMENSIONS = f"{_OLD_DIMENSIONS} OR (kind = 'cover' AND width = 1600 AND height = 900)"


def upgrade() -> None:
    op.alter_column(
        "media_files",
        "kind",
        existing_type=sa.String(6),
        type_=sa.String(16),
        existing_nullable=False,
    )
    op.drop_constraint("ck_media_files_kind_dimensions", "media_files", type_="check")
    op.create_check_constraint(
        "ck_media_files_kind_dimensions",
        "media_files",
        _NEW_DIMENSIONS,
    )
    op.add_column("activities", sa.Column("cover_media_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_activities_cover_media_id",
        "activities",
        "media_files",
        ["cover_media_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(
        "uq_activities_cover_media_id",
        "activities",
        ["cover_media_id"],
        unique=True,
        postgresql_where=sa.text("cover_media_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_activities_cover_media_id", table_name="activities")
    op.drop_constraint("fk_activities_cover_media_id", "activities", type_="foreignkey")
    op.drop_column("activities", "cover_media_id")
    op.execute(sa.text("DELETE FROM media_files WHERE kind = 'cover'"))
    op.drop_constraint("ck_media_files_kind_dimensions", "media_files", type_="check")
    op.create_check_constraint(
        "ck_media_files_kind_dimensions",
        "media_files",
        _OLD_DIMENSIONS,
    )
    op.alter_column(
        "media_files",
        "kind",
        existing_type=sa.String(16),
        type_=sa.String(6),
        existing_nullable=False,
    )
