"""Add recommendation requests, candidate snapshots and impressions (§6.5, ADR 0014, T-W2.02).

Each For You request stores every eligible candidate up to 200 with the feature values read when
it was served (INV-10), and the served top K as impressions. There is no `joined_at`: joins are
attributed offline (§11.2). Deleting a user, or withdrawing research consent, removes the rows.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0016_recommendations"
down_revision = "0015_category_prefs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "recommendation_requests",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("request_id", sa.String(64), nullable=False),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE", name="fk_recommendation_requests_user"),
            nullable=False,
        ),
        sa.Column("ranker_version", sa.String(64), nullable=False),
        sa.Column("config_hash", sa.CHAR(64), nullable=False),
        sa.Column("feature_schema", sa.String(32), nullable=False),
        # FK to experiment assignments when the experiments module exists (T-W8.01).
        sa.Column("experiment_assignment_id", sa.Uuid()),
        sa.Column("candidate_count", sa.Integer(), nullable=False),
        sa.Column("context", JSONB(), nullable=False),
        sa.Column("generated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "config_hash ~ '^[0-9a-f]{64}$'", name="ck_recommendation_requests_config_hash"
        ),
        sa.CheckConstraint(
            "candidate_count >= 0", name="ck_recommendation_requests_candidate_count"
        ),
    )
    op.create_index(
        "ix_recommendation_requests_user_generated",
        "recommendation_requests",
        ["user_id", "generated_at"],
    )
    op.create_table(
        "recommendation_candidates",
        sa.Column(
            "recommendation_request_id",
            sa.Uuid(),
            sa.ForeignKey(
                "recommendation_requests.id",
                ondelete="CASCADE",
                name="fk_recommendation_candidates_request",
            ),
            primary_key=True,
        ),
        sa.Column(
            "activity_id",
            sa.Uuid(),
            sa.ForeignKey(
                "activities.id", ondelete="CASCADE", name="fk_recommendation_candidates_activity"
            ),
            primary_key=True,
        ),
        sa.Column("rank", sa.Integer(), nullable=False),
        sa.Column("score", sa.Float(), nullable=False),
        sa.Column("features", JSONB(), nullable=False),
        sa.UniqueConstraint(
            "recommendation_request_id", "rank", name="uq_recommendation_candidates_rank"
        ),
        sa.CheckConstraint("rank BETWEEN 1 AND 200", name="ck_recommendation_candidates_rank"),
    )
    op.create_index(
        "ix_recommendation_candidates_activity", "recommendation_candidates", ["activity_id"]
    )
    op.create_table(
        "recommendation_impressions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("recommendation_request_id", sa.Uuid(), nullable=False),
        sa.Column("activity_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        sa.Column("relevance_score", sa.Float(), nullable=False),
        sa.Column("final_score", sa.Float(), nullable=False),
        sa.Column("interleave_team", sa.String(8)),
        sa.Column("served_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("viewed_at", sa.DateTime(timezone=True)),
        sa.Column("clicked_at", sa.DateTime(timezone=True)),
        sa.ForeignKeyConstraint(
            ["recommendation_request_id", "activity_id"],
            [
                "recommendation_candidates.recommendation_request_id",
                "recommendation_candidates.activity_id",
            ],
            ondelete="CASCADE",
            name="fk_recommendation_impressions_candidate",
        ),
        sa.UniqueConstraint(
            "recommendation_request_id",
            "activity_id",
            name="uq_recommendation_impressions_activity",
        ),
        sa.UniqueConstraint(
            "recommendation_request_id", "position", name="uq_recommendation_impressions_position"
        ),
        sa.CheckConstraint("position >= 1", name="ck_recommendation_impressions_position"),
        sa.CheckConstraint(
            "viewed_at >= served_at AND clicked_at >= served_at",
            name="ck_recommendation_impressions_after_served",
        ),
    )


def downgrade() -> None:
    op.drop_table("recommendation_impressions")
    op.drop_table("recommendation_candidates")
    op.drop_table("recommendation_requests")
