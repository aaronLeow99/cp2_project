"""Twelve broad categories (ADR 0026 decision 3, PR 5).

Upgrade drops `categories.cover_color_key` and `categories.is_team_based` (owner, 2026-12-23: no
code reads either), adds `asks_level`, seeds the twelve categories (`0036_categories.sql`), and
moves every activity, interest and Explore pin of the twelve old categories to its new category
(owner's mapping, 2026-12-23). Interests that merge keep one row with the higher `self_skill`;
pins that merge keep the first position and are renumbered from 1. The old categories are then
deleted. Each step logs its row count.

Old category ids stay in research rows that copied them into JSON
(`recommendation_candidates.features`, `recommendation_requests.context`): those are records of
what was served, with no foreign key, and no code reads the category back from them.

Downgrade restores the old columns and the twelve old categories with their original ids, and
moves rows back through one old category per new one: Sports to futsal, Tabletop Games to
board-games, Outdoor & Adventure to hiking, Fitness & Wellness to running, Music & Performance to
karaoke. It refuses while any row uses one of the seven categories with no old counterpart. The
merges cannot be undone: the original categories come back only from the backup taken before the
upgrade (`pnpm db:backup`).
"""

import logging
from pathlib import Path

import sqlalchemy as sa
from alembic import op

revision = "0036_twelve_categories"
down_revision = "0035_drop_badges"
branch_labels = None
depends_on = None

log = logging.getLogger("alembic.runtime.migration")
_SEEDS = Path(__file__).resolve().parents[2] / "seeds"
_COVER_KEYS = "('orange', 'green', 'blue', 'violet', 'teal', 'rose', 'amber', 'slate')"

# Old code -> new code (owner, 2026-12-23).
MAPPING = {
    "futsal": "sports",
    "badminton": "sports",
    "basketball": "sports",
    "volleyball": "sports",
    "pickleball": "sports",
    "table-tennis": "sports",
    "football": "sports",
    "board-games": "tabletop-games",
    "mahjong": "tabletop-games",
    "hiking": "outdoor-adventure",
    "running": "fitness-wellness",
    "karaoke": "music-performance",
}
NEW_CODES = (
    "sports",
    "tabletop-games",
    "video-games",
    "outdoor-adventure",
    "fitness-wellness",
    "music-performance",
    "arts-crafts",
    "food-drink",
    "learning-workshops",
    "social-meetups",
    "volunteering",
    "culture-trips",
)
BACK = {
    "sports": "futsal",
    "tabletop-games": "board-games",
    "outdoor-adventure": "hiking",
    "fitness-wellness": "running",
    "music-performance": "karaoke",
}
# The old rows as migrations 0003 and 0010 left them:
# id, code, name, is_team_based, is_outdoor, is_pilot, icon, cover_color_key, sort_order.
OLD_ROWS = (
    (
        "498d10d3-df01-4dec-a2bc-2c181696f57c",
        "futsal",
        "Futsal",
        True,
        False,
        True,
        "goal",
        "orange",
        10,
    ),
    (
        "c619b919-e3e0-4168-b1d6-a2361830a622",
        "badminton",
        "Badminton",
        False,
        False,
        True,
        "feather",
        "green",
        20,
    ),
    (
        "780a5b6b-4ec2-43e2-bd2c-ccd937ca8cb0",
        "board-games",
        "Board games",
        False,
        False,
        True,
        "dices",
        "violet",
        30,
    ),
    (
        "83b9268c-976d-4921-b814-898ca04f651b",
        "mahjong",
        "Mahjong",
        False,
        False,
        False,
        "grid-3x3",
        "rose",
        40,
    ),
    (
        "e32b7fb5-5f4c-475f-8d5f-fca268551324",
        "basketball",
        "Basketball",
        True,
        False,
        False,
        "dribbble",
        "amber",
        50,
    ),
    (
        "9224778a-da64-4d99-a3a7-79fa3f2addc3",
        "volleyball",
        "Volleyball",
        True,
        False,
        False,
        "volleyball",
        "blue",
        60,
    ),
    (
        "c342f9ff-3f61-4b9f-bae2-110eefa1e23d",
        "pickleball",
        "Pickleball",
        False,
        False,
        False,
        "circle-dot",
        "teal",
        70,
    ),
    (
        "4dfbd3ed-af3d-4c07-8999-bfcc46023581",
        "table-tennis",
        "Table tennis",
        False,
        False,
        False,
        "circle-dot",
        "slate",
        80,
    ),
    (
        "e87d2a2e-85b5-4d66-9191-ac87954959f9",
        "football",
        "Football",
        True,
        True,
        False,
        "trophy",
        "green",
        90,
    ),
    (
        "ffd91371-2a9b-45cf-800e-bb39e311549a",
        "hiking",
        "Hiking",
        False,
        True,
        False,
        "mountain",
        "teal",
        100,
    ),
    (
        "c52f62fa-00b5-4fc7-a206-89305039a740",
        "running",
        "Running",
        False,
        True,
        False,
        "footprints",
        "orange",
        110,
    ),
    (
        "c6e523e8-980d-4140-b752-05d0c0df8f28",
        "karaoke",
        "Karaoke",
        False,
        False,
        False,
        "mic-vocal",
        "violet",
        120,
    ),
)


def _run(statement: str, **params: object) -> int:
    return int(op.get_bind().execute(sa.text(statement), params).rowcount)


def _mapping_table(name: str, pairs: dict[str, str]) -> None:
    """A temporary (from_id, to_id) table for the given code pairs."""
    op.execute(f"CREATE TEMP TABLE {name} (from_id uuid PRIMARY KEY, to_id uuid NOT NULL)")
    for source, target in pairs.items():
        _run(
            f"INSERT INTO {name} SELECT s.id, t.id FROM categories s, categories t"
            " WHERE s.code = :source AND t.code = :target",
            source=source,
            target=target,
        )


def _move(name: str, merge_skill: str, label: str) -> None:
    """Move activities, interests and pins through a mapping table, merging duplicates."""
    moved = _run(
        f"UPDATE activities a SET category_id = m.to_id FROM {name} m"
        " WHERE a.category_id = m.from_id"
    )
    log.info("0036: %s moved %s activities", label, moved)

    op.execute(
        "CREATE TEMP TABLE moved_interests AS"
        f" SELECT i.user_id, m.to_id AS category_id, {merge_skill}(i.self_skill) AS self_skill,"
        " count(*) AS merged"
        f" FROM user_interests i JOIN {name} m ON m.from_id = i.category_id"
        " GROUP BY i.user_id, m.to_id"
    )
    removed = _run(f"DELETE FROM user_interests WHERE category_id IN (SELECT from_id FROM {name})")
    kept = _run(
        "INSERT INTO user_interests (user_id, category_id, self_skill)"
        " SELECT user_id, category_id, self_skill FROM moved_interests"
    )
    log.info("0036: %s moved %s interests into %s", label, removed, kept)

    op.execute(
        "CREATE TEMP TABLE moved_pins AS"
        " SELECT p.user_id, m.to_id AS category_id,"
        " row_number() OVER (PARTITION BY p.user_id ORDER BY min(p.position)) AS position"
        f" FROM user_category_prefs p JOIN {name} m ON m.from_id = p.category_id"
        " GROUP BY p.user_id, m.to_id"
    )
    removed = _run(
        f"DELETE FROM user_category_prefs WHERE category_id IN (SELECT from_id FROM {name})"
    )
    # Pins that did not move keep their place; moved pins follow them in their old order.
    kept = _run(
        "INSERT INTO user_category_prefs (user_id, category_id, position)"
        " SELECT m.user_id, m.category_id, m.position + coalesce(("
        "   SELECT max(p.position) FROM user_category_prefs p WHERE p.user_id = m.user_id), 0)"
        " FROM moved_pins m"
    )
    log.info("0036: %s moved %s pins into %s", label, removed, kept)
    op.execute("DROP TABLE moved_interests")
    op.execute("DROP TABLE moved_pins")
    op.execute(f"DROP TABLE {name}")


def upgrade() -> None:
    op.drop_constraint("ck_categories_cover_color_key", "categories", type_="check")
    op.drop_column("categories", "cover_color_key")
    op.drop_column("categories", "is_team_based")
    op.add_column(
        "categories",
        sa.Column("asks_level", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.execute((_SEEDS / "0036_categories.sql").read_text(encoding="utf-8"))

    _mapping_table("category_map", MAPPING)
    _move("category_map", "max", "upgrade")
    deleted = _run("DELETE FROM categories WHERE code = ANY(:codes)", codes=list(MAPPING))
    log.info("0036: deleted %s old categories", deleted)


def downgrade() -> None:
    orphans = op.get_bind().scalar(
        sa.text(
            "SELECT string_agg(DISTINCT c.code, ', ') FROM categories c WHERE c.code = ANY(:codes)"
            " AND (EXISTS (SELECT 1 FROM activities a WHERE a.category_id = c.id)"
            " OR EXISTS (SELECT 1 FROM user_interests i WHERE i.category_id = c.id)"
            " OR EXISTS (SELECT 1 FROM user_category_prefs p WHERE p.category_id = c.id))"
        ),
        {"codes": [code for code in NEW_CODES if code not in BACK]},
    )
    if orphans:
        raise RuntimeError(
            f"0036 downgrade: rows use categories with no old counterpart ({orphans}); "
            "restore the backup taken before the upgrade instead"
        )

    op.add_column(
        "categories",
        sa.Column("is_team_based", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.alter_column("categories", "is_team_based", server_default=None)
    op.add_column(
        "categories",
        sa.Column("cover_color_key", sa.String(16), nullable=False, server_default="slate"),
    )
    op.create_check_constraint(
        "ck_categories_cover_color_key", "categories", f"cover_color_key IN {_COVER_KEYS}"
    )
    for row in OLD_ROWS:
        _run(
            "INSERT INTO categories (id, code, name, is_team_based, is_outdoor, is_pilot, icon,"
            " cover_color_key, sort_order, asks_level)"
            " VALUES (:id, :code, :name, :team, :outdoor, :pilot, :icon, :cover, :sort, false)",
            **dict(
                zip(
                    ("id", "code", "name", "team", "outdoor", "pilot", "icon", "cover", "sort"),
                    row,
                    strict=True,
                )
            ),
        )

    _mapping_table("category_back", BACK)
    _move("category_back", "max", "downgrade")
    deleted = _run("DELETE FROM categories WHERE code = ANY(:codes)", codes=list(NEW_CODES))
    log.info("0036: deleted %s new categories", deleted)
    op.drop_column("categories", "asks_level")
