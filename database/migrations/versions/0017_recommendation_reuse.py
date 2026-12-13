"""Add the parameter hash and lookup index for recommendation reuse."""

import sqlalchemy as sa
from alembic import op

revision = "0017_recommendation_reuse"
down_revision = "0016_recommendations"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Historical snapshots have no hash and remain available for offline analysis.
    op.add_column("recommendation_requests", sa.Column("params_hash", sa.CHAR(64)))
    op.create_index(
        "ix_recommendation_requests_user_params_generated",
        "recommendation_requests",
        ["user_id", "params_hash", sa.text("generated_at DESC")],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_recommendation_requests_user_params_generated",
        table_name="recommendation_requests",
    )
    op.drop_column("recommendation_requests", "params_hash")
