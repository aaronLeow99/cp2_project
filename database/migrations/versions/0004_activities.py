"""Add venues and activities with PostGIS and time range constraints."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import TSTZRANGE

revision = "0004_activities"
down_revision = "0003_users"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE venues (
            id uuid PRIMARY KEY,
            name text NOT NULL,
            address text NOT NULL,
            location geography(Point,4326) NOT NULL
        )
    """)
    op.create_index("ix_venues_location", "venues", ["location"], postgresql_using="gist")

    op.create_table(
        "activities",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("organiser_id", sa.Uuid(), nullable=False),
        sa.Column("category_id", sa.Uuid(), nullable=False),
        sa.Column("venue_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("time_range", TSTZRANGE(), nullable=False),
        sa.Column("min_players", sa.Integer(), nullable=False),
        sa.Column("max_players", sa.Integer(), nullable=False),
        sa.Column("waitlist_capacity", sa.Integer(), nullable=False),
        sa.Column("fee_minor_units", sa.Integer(), nullable=False),
        sa.Column("currency", sa.CHAR(3), nullable=False, server_default="MYR"),
        sa.Column("skill_min", sa.Integer(), nullable=False),
        sa.Column("skill_max", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="draft"),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("cancelled_at", sa.DateTime(timezone=True)),
        sa.ForeignKeyConstraint(["organiser_id"], ["users.id"], name="fk_activities_organiser"),
        sa.ForeignKeyConstraint(["category_id"], ["categories.id"], name="fk_activities_category"),
        sa.ForeignKeyConstraint(["venue_id"], ["venues.id"], name="fk_activities_venue"),
        sa.CheckConstraint("min_players > 0", name="ck_activities_min_players"),
        sa.CheckConstraint("max_players >= min_players", name="ck_activities_max_players"),
        sa.CheckConstraint("waitlist_capacity >= 0", name="ck_activities_waitlist_capacity"),
        sa.CheckConstraint("fee_minor_units >= 0", name="ck_activities_fee"),
        sa.CheckConstraint("skill_min <= skill_max", name="ck_activities_skill_range"),
        sa.CheckConstraint(
            "NOT isempty(time_range) AND NOT lower_inf(time_range) AND NOT upper_inf(time_range) "
            "AND isfinite(lower(time_range)) AND isfinite(upper(time_range)) "
            "AND lower_inc(time_range) AND NOT upper_inc(time_range)",
            name="ck_activities_time_range",
        ),
        sa.CheckConstraint(
            "status IN ('draft', 'published', 'cancelled', 'completed')",
            name="ck_activities_status",
        ),
        sa.CheckConstraint("version >= 1", name="ck_activities_version"),
    )
    op.create_index(
        "ix_activities_time_range", "activities", ["time_range"], postgresql_using="gist"
    )
    op.create_index("ix_activities_status_organiser_id", "activities", ["status", "organiser_id"])


def downgrade() -> None:
    op.drop_table("activities")
    op.drop_table("venues")
