"""The result of the teams and the ratings it moves (ADR 0030). No existing row changes."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0044_team_results"
down_revision = "0043_teams"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "team_formations", sa.Column("places", postgresql.ARRAY(sa.SmallInteger()), nullable=True)
    )
    op.add_column(
        "team_formations", sa.Column("rated_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.create_check_constraint(
        "ck_team_formations_places", "team_formations", "cardinality(places) = team_count"
    )
    op.create_check_constraint(
        "ck_team_formations_rated_at", "team_formations", "rated_at IS NULL OR places IS NOT NULL"
    )
    op.create_table(
        "skill_ratings",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", name="fk_skill_ratings_user"),
            primary_key=True,
        ),
        sa.Column(
            "category_id",
            sa.Uuid(),
            sa.ForeignKey("categories.id", name="fk_skill_ratings_category"),
            primary_key=True,
        ),
        sa.Column("level", sa.String(16), primary_key=True),
        sa.Column("mu", sa.Double(), nullable=False),
        sa.Column("sigma", sa.Double(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "level IN ('beginner', 'intermediate', 'advanced')", name="ck_skill_ratings_level"
        ),
        sa.CheckConstraint("sigma > 0", name="ck_skill_ratings_sigma"),
    )


def downgrade() -> None:
    op.drop_table("skill_ratings")
    op.drop_column("team_formations", "rated_at")
    op.drop_column("team_formations", "places")
