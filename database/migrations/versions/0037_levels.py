"""Activity and RSVP levels (ADR 0026 decision 4, PR 6).

Upgrade gives every activity a `level` (all_levels, beginner, intermediate or advanced; never
null, default all_levels) and drops `skill_min`, `skill_max` and their check. Every existing
activity becomes All levels (owner, 2026-12-23): on the data this runs on, every activity allows
1 to 5, the open range. RSVPs get a nullable `level` (beginner, intermediate or advanced) and
`level_at`, when it was last given: existing RSVPs keep null ("Not set"), and nobody's level is
guessed. `user_interests.self_skill` is dropped: onboarding asks no level any more. Each step
logs its row count.

Recommendation rows that copied `self_skill`, `skill_min` or `skill_max` into JSON
(`recommendation_candidates.features`, `recommendation_requests.context`) are records of what was
served and stay as they are; new rows use features `rq1-candidate-v2`.

Downgrade restores `skill_min` 1 and `skill_max` 5 on every activity and `self_skill` 3 on every
interest, and drops both `level` columns. The activity levels, the RSVP levels and the original
self-rated levels come back only from the backup taken before the upgrade (`pnpm db:backup`).

Deploy with 0036, never 0036 alone (PLAN.md D-34): 0036 merges interests at the higher self-rated
level, which joins still check until this migration removes the check.
"""

import logging

import sqlalchemy as sa
from alembic import op

revision = "0037_levels"
down_revision = "0036_twelve_categories"
branch_labels = None
depends_on = None

log = logging.getLogger("alembic.runtime.migration")

ACTIVITY_LEVELS = "('all_levels', 'beginner', 'intermediate', 'advanced')"
RSVP_LEVELS = "('beginner', 'intermediate', 'advanced')"


def _count(statement: str) -> int:
    return int(op.get_bind().execute(sa.text(statement)).scalar_one())


def upgrade() -> None:
    op.add_column(
        "activities",
        sa.Column("level", sa.String(16), nullable=False, server_default="all_levels"),
    )
    op.create_check_constraint("ck_activities_level", "activities", f"level IN {ACTIVITY_LEVELS}")
    log.info("0037: %s activities set to all_levels", _count("SELECT count(*) FROM activities"))
    op.drop_constraint("ck_activities_skill_range", "activities", type_="check")
    op.drop_column("activities", "skill_min")
    op.drop_column("activities", "skill_max")

    op.add_column("rsvps", sa.Column("level", sa.String(16), nullable=True))
    op.add_column("rsvps", sa.Column("level_at", sa.DateTime(timezone=True), nullable=True))
    op.create_check_constraint(
        "ck_rsvps_level", "rsvps", f"level IS NULL OR level IN {RSVP_LEVELS}"
    )
    log.info("0037: %s rsvps keep no level", _count("SELECT count(*) FROM rsvps"))

    log.info(
        "0037: dropped self_skill from %s interests", _count("SELECT count(*) FROM user_interests")
    )
    op.drop_constraint("ck_user_interests_skill", "user_interests", type_="check")
    op.drop_column("user_interests", "self_skill")


def downgrade() -> None:
    op.add_column(
        "user_interests",
        sa.Column("self_skill", sa.SmallInteger(), nullable=False, server_default="3"),
    )
    op.alter_column("user_interests", "self_skill", server_default=None)
    op.create_check_constraint(
        "ck_user_interests_skill", "user_interests", "self_skill BETWEEN 1 AND 5"
    )
    log.info(
        "0037: %s interests set to self_skill 3", _count("SELECT count(*) FROM user_interests")
    )

    log.info(
        "0037: dropped the level of %s rsvps",
        _count("SELECT count(*) FROM rsvps WHERE level IS NOT NULL"),
    )
    op.drop_constraint("ck_rsvps_level", "rsvps", type_="check")
    op.drop_column("rsvps", "level_at")
    op.drop_column("rsvps", "level")

    op.add_column(
        "activities", sa.Column("skill_min", sa.Integer(), nullable=False, server_default="1")
    )
    op.add_column(
        "activities", sa.Column("skill_max", sa.Integer(), nullable=False, server_default="5")
    )
    op.alter_column("activities", "skill_min", server_default=None)
    op.alter_column("activities", "skill_max", server_default=None)
    op.create_check_constraint("ck_activities_skill_range", "activities", "skill_min <= skill_max")
    log.info(
        "0037: %s activities set to skill 1 to 5 (dropped %s non-default levels)",
        _count("SELECT count(*) FROM activities"),
        _count("SELECT count(*) FROM activities WHERE level <> 'all_levels'"),
    )
    op.drop_constraint("ck_activities_level", "activities", type_="check")
    op.drop_column("activities", "level")
