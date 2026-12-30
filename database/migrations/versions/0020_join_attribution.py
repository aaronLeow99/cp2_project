"""Record where a join came from, for offline RQ1 attribution (T-W3.02, ADR 0014)."""

import sqlalchemy as sa
from alembic import op

revision = "0020_join_attribution"
down_revision = "0019_activity_publish"
branch_labels = None
depends_on = None

SOURCES = "('for_you', 'explore', 'search', 'share_link', 'other')"


def upgrade() -> None:
    # Written only on join transitions, and only with active research consent (O1): a re-join
    # reuses the RSVP row, so each join keeps its own source on its own history row.
    op.add_column("rsvp_status_history", sa.Column("source", sa.String(16)))
    op.create_check_constraint(
        "ck_rsvp_history_source", "rsvp_status_history", f"source IN {SOURCES}"
    )
    # Withdrawing research consent deletes the impressions; the link goes with them.
    op.add_column(
        "rsvp_status_history",
        sa.Column(
            "impression_id",
            sa.Uuid(),
            sa.ForeignKey(
                "recommendation_impressions.id",
                name="fk_rsvp_history_impression",
                ondelete="SET NULL",
            ),
        ),
    )
    op.create_index(
        "ix_rsvp_history_impression",
        "rsvp_status_history",
        ["impression_id"],
        postgresql_where=sa.text("impression_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_rsvp_history_impression", "rsvp_status_history")
    op.drop_column("rsvp_status_history", "impression_id")
    op.drop_constraint("ck_rsvp_history_source", "rsvp_status_history", type_="check")
    op.drop_column("rsvp_status_history", "source")
