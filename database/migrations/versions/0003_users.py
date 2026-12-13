"""Add profiles, additive roles, interests, and consent records."""

import sqlalchemy as sa
from alembic import op

revision = "0003_users"
down_revision = "0002_authentication"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE users ADD COLUMN home_point geography(Point,4326)")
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

    op.create_table(
        "categories",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("code", sa.String(32), unique=True, nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("is_team_based", sa.Boolean(), nullable=False),
        sa.Column("is_outdoor", sa.Boolean(), nullable=False),
    )
    op.execute("""
        INSERT INTO categories (id, code, name, is_team_based, is_outdoor) VALUES
        ('498d10d3-df01-4dec-a2bc-2c181696f57c', 'futsal', 'Futsal', true, false),
        ('c619b919-e3e0-4168-b1d6-a2361830a622', 'badminton', 'Badminton', false, false),
        ('780a5b6b-4ec2-43e2-bd2c-ccd937ca8cb0', 'board-games', 'Board games', false, false)
    """)
    op.create_table(
        "user_interests",
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("category_id", sa.Uuid(), primary_key=True),
        sa.Column("self_skill", sa.SmallInteger(), nullable=False),
        sa.ForeignKeyConstraint(
            ["category_id"], ["categories.id"], name="fk_user_interests_category"
        ),
        sa.CheckConstraint("self_skill BETWEEN 1 AND 5", name="ck_user_interests_skill"),
    )
    op.create_table(
        "consent_records",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("consent_type", sa.String(16), nullable=False),
        sa.Column("consent_version", sa.String(64), nullable=False),
        sa.Column(
            "granted_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("withdrawn_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("consent_type IN ('terms', 'research')", name="ck_consent_records_type"),
        sa.CheckConstraint(
            "withdrawn_at IS NULL OR withdrawn_at >= granted_at", name="ck_consent_records_dates"
        ),
    )
    op.create_index(
        "uq_consent_active_version",
        "consent_records",
        ["user_id", "consent_type", "consent_version"],
        unique=True,
        postgresql_where=sa.text("withdrawn_at IS NULL"),
    )


def downgrade() -> None:
    op.drop_table("consent_records")
    op.drop_table("user_interests")
    op.drop_table("categories")
    op.drop_table("user_roles")
    op.drop_column("users", "home_point")
