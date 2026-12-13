"""Add activities.public_slug and the title trigram index (system_design §6.2, T-W2.01).

`public_slug` is 10 random base62 characters, never sequential (INV-21). Existing rows are
backfilled here; new rows get one from the activities service. pg_trgm (§4) backs `q` search
on titles; it is a trusted extension, so the database owner can create it.
"""

import secrets
import string

import sqlalchemy as sa
from alembic import op

revision = "0014_activity_slug_search"
down_revision = "0013_onboarding"
branch_labels = None
depends_on = None

_ALPHABET = string.digits + string.ascii_uppercase + string.ascii_lowercase


def _slug() -> str:
    return "".join(secrets.choice(_ALPHABET) for _ in range(10))


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    op.add_column("activities", sa.Column("public_slug", sa.CHAR(10)))

    conn = op.get_bind()
    ids = conn.execute(sa.text("SELECT id FROM activities")).scalars().all()
    used: set[str] = set()
    for activity_id in ids:
        slug = _slug()
        while slug in used:
            slug = _slug()
        used.add(slug)
        conn.execute(
            sa.text("UPDATE activities SET public_slug = :slug WHERE id = :id"),
            {"slug": slug, "id": activity_id},
        )

    op.alter_column("activities", "public_slug", nullable=False)
    op.create_unique_constraint("uq_activities_public_slug", "activities", ["public_slug"])
    op.create_check_constraint(
        "ck_activities_public_slug", "activities", "public_slug ~ '^[0-9A-Za-z]{10}$'"
    )
    op.execute(
        "CREATE INDEX ix_activities_title_trgm ON activities USING gin (title gin_trgm_ops)"
    )


def downgrade() -> None:
    # pg_trgm stays: removing an extension is not this migration's call, and it is harmless.
    op.drop_index("ix_activities_title_trgm", table_name="activities")
    op.drop_constraint("ck_activities_public_slug", "activities", type_="check")
    op.drop_constraint("uq_activities_public_slug", "activities", type_="unique")
    op.drop_column("activities", "public_slug")
