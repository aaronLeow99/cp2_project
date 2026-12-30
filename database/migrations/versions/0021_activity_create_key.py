"""Store account-scoped activity create keys and payload fingerprints."""

import sqlalchemy as sa
from alembic import op

revision = "0021_activity_create_key"
down_revision = "0020_join_attribution"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("activities", sa.Column("create_key", sa.String(128)))
    op.add_column("activities", sa.Column("create_fingerprint", sa.CHAR(64)))
    op.create_unique_constraint(
        "uq_activities_create_key", "activities", ["organiser_id", "create_key"]
    )
    op.create_check_constraint(
        "ck_activities_create_fingerprint",
        "activities",
        "(create_key IS NULL) = (create_fingerprint IS NULL)",
    )


def downgrade() -> None:
    op.drop_constraint("ck_activities_create_fingerprint", "activities", type_="check")
    op.drop_constraint("uq_activities_create_key", "activities", type_="unique")
    op.drop_column("activities", "create_fingerprint")
    op.drop_column("activities", "create_key")
