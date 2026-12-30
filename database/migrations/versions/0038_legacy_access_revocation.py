"""Track revocation of access tokens issued before they carried a session family."""

import sqlalchemy as sa
from alembic import op

revision = "0038_legacy_access_revocation"
down_revision = "0037_levels"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("legacy_access_revoked", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    op.drop_column("users", "legacy_access_revoked")
