"""Store metadata for processed profile images and the active image for each slot."""

import sqlalchemy as sa
from alembic import op

revision = "0033_profile_media"
down_revision = "0032_attendance_badges"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "media_files",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "owner_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("kind", sa.String(6), nullable=False),
        sa.Column("path", sa.String(64), nullable=False, unique=True),
        sa.Column("width", sa.Integer(), nullable=False),
        sa.Column("height", sa.Integer(), nullable=False),
        sa.Column("bytes", sa.Integer(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "(kind = 'avatar' AND width = 400 AND height = 400) OR "
            "(kind = 'banner' AND width = 1500 AND height = 500)",
            name="ck_media_files_kind_dimensions",
        ),
        sa.CheckConstraint("bytes BETWEEN 1 AND 2097152", name="ck_media_files_bytes"),
    )
    op.create_index("ix_media_files_owner_id", "media_files", ["owner_id"])
    for kind in ("avatar", "banner"):
        name = f"{kind}_media_id"
        op.add_column("users", sa.Column(name, sa.Uuid(), nullable=True))
        op.create_foreign_key(
            f"fk_users_{name}", "users", "media_files", [name], ["id"], ondelete="SET NULL"
        )


def downgrade() -> None:
    for kind in ("avatar", "banner"):
        name = f"{kind}_media_id"
        op.drop_constraint(f"fk_users_{name}", "users", type_="foreignkey")
        op.drop_column("users", name)
    op.drop_table("media_files")
