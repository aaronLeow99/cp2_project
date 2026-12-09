"""Add seeded regions, category display fields and venue areas."""

import logging
from pathlib import Path

import sqlalchemy as sa
from alembic import op

revision = "0010_regions_categories"
down_revision = "0009_attendance"
branch_labels = None
depends_on = None

_SEEDS = Path(__file__).resolve().parents[2] / "seeds"
_COVER_KEYS = "('orange', 'green', 'blue', 'violet', 'teal', 'rose', 'amber', 'slate')"
_NEW_CATEGORIES = (
    "mahjong",
    "basketball",
    "volleyball",
    "pickleball",
    "table-tennis",
    "football",
    "hiking",
    "running",
    "karaoke",
)
_log = logging.getLogger("alembic.runtime.migration")


def _seed(name: str) -> None:
    op.execute((_SEEDS / name).read_text(encoding="utf-8"))


def upgrade() -> None:
    op.execute("""
        CREATE TABLE regions (
            id uuid PRIMARY KEY,
            parent_id uuid REFERENCES regions (id),
            level varchar(16) NOT NULL,
            code varchar(64) NOT NULL UNIQUE,
            name text NOT NULL,
            centroid geography(Point,4326),
            sort_order integer NOT NULL DEFAULT 0,
            CONSTRAINT ck_regions_level CHECK (level IN ('country', 'state', 'area')),
            CONSTRAINT ck_regions_parent CHECK ((level = 'country') = (parent_id IS NULL)),
            CONSTRAINT ck_regions_area_centroid CHECK (level <> 'area' OR centroid IS NOT NULL)
        )
    """)
    op.create_index("ix_regions_parent_id", "regions", ["parent_id"])
    _seed("0010_regions.sql")

    op.add_column(
        "categories",
        sa.Column("is_pilot", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "categories", sa.Column("icon", sa.String(32), nullable=False, server_default="circle")
    )
    op.add_column(
        "categories",
        sa.Column("cover_color_key", sa.String(16), nullable=False, server_default="slate"),
    )
    op.add_column(
        "categories", sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0")
    )
    op.add_column(
        "categories",
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.create_check_constraint(
        "ck_categories_cover_color_key", "categories", f"cover_color_key IN {_COVER_KEYS}"
    )
    _seed("0010_categories.sql")

    op.add_column(
        "venues",
        sa.Column("area_id", sa.Uuid(), sa.ForeignKey("regions.id", name="fk_venues_area")),
    )
    op.alter_column("venues", "location", nullable=True)
    op.execute("""
        UPDATE venues SET area_id = (
            SELECT r.id FROM regions AS r WHERE r.level = 'area'
            ORDER BY ST_Distance(r.centroid, venues.location), r.code LIMIT 1
        )
        WHERE area_id IS NULL
    """)
    _rename_duplicate_venues()
    op.alter_column("venues", "area_id", nullable=False)
    op.create_index(
        "uq_venues_area_name", "venues", ["area_id", sa.text("lower(name)")], unique=True
    )


def _rename_duplicate_venues() -> None:
    """Suffix later duplicates in one area with ' (2)', ' (3)', ...; log every rename."""
    renamed = (
        op.get_bind()
        .execute(
            sa.text("""
        WITH ranked AS (
            SELECT id, name, row_number() OVER (
                PARTITION BY area_id, lower(name) ORDER BY id
            ) AS n
            FROM venues
        )
        UPDATE venues SET name = ranked.name || ' (' || ranked.n || ')'
        FROM ranked WHERE venues.id = ranked.id AND ranked.n > 1
        RETURNING venues.id, ranked.name, venues.name
    """)
        )
        .all()
    )
    for venue_id, old, new in renamed:
        _log.warning("0010 renamed duplicate venue %s: %r -> %r", venue_id, old, new)


def downgrade() -> None:
    op.drop_index("uq_venues_area_name", table_name="venues")
    op.alter_column("venues", "location", nullable=False)
    op.drop_column("venues", "area_id")
    op.execute(
        sa.text("DELETE FROM categories WHERE code IN :codes").bindparams(
            sa.bindparam("codes", value=list(_NEW_CATEGORIES), expanding=True)
        )
    )
    op.drop_constraint("ck_categories_cover_color_key", "categories", type_="check")
    for column in ("is_active", "sort_order", "cover_color_key", "icon", "is_pilot"):
        op.drop_column("categories", column)
    op.drop_table("regions")
