"""Drop account roles: there is one user type (ADR 0026, PR 3).

Downgrade recreates `user_roles` as migration 0003 made it and gives every user `participant`.
It cannot bring back any other role (organiser, researcher, admin): restore those from the
backup taken before the upgrade (`pnpm db:backup`).
"""

import sqlalchemy as sa
from alembic import op

revision = "0034_drop_user_roles"
down_revision = "0033_profile_media"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_table("user_roles")


def downgrade() -> None:
    op.create_table(
        "user_roles",
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("role", sa.String(16), primary_key=True),
        sa.CheckConstraint(
            "role IN ('participant', 'organiser', 'researcher', 'admin')", name="ck_user_roles_role"
        ),
    )
    op.execute("INSERT INTO user_roles (user_id, role) SELECT id, 'participant' FROM users")
