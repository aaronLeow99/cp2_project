"""Store the private browse preference and complete the list of Malaysian states."""

from uuid import UUID, uuid5

import sqlalchemy as sa
from alembic import op

revision = "0040_browse_region"
down_revision = "0039_create_form_fields"
branch_labels = None
depends_on = None

_COUNTRY_ID = UUID("0003d90e-9ee3-4d13-8598-ab5c222cb12b")
# Department of Statistics Malaysia: https://mysubnasional.dosm.gov.my/states
# Kuala Lumpur and Selangor already exist. Their ids and 36 areas stay in place.
_STATES = {
    "my-jhr": "Johor",
    "my-kdh": "Kedah",
    "my-ktn": "Kelantan",
    "my-lbn": "Labuan",
    "my-mlk": "Melaka",
    "my-nsn": "Negeri Sembilan",
    "my-phg": "Pahang",
    "my-prk": "Perak",
    "my-pls": "Perlis",
    "my-png": "Pulau Pinang",
    "my-pjy": "Putrajaya",
    "my-sbh": "Sabah",
    "my-swk": "Sarawak",
    "my-trg": "Terengganu",
}


def upgrade() -> None:
    op.add_column("user_settings", sa.Column("browse_region_id", sa.Uuid()))
    op.create_foreign_key(
        "fk_user_settings_browse_region",
        "user_settings",
        "regions",
        ["browse_region_id"],
        ["id"],
        ondelete="SET NULL",
    )
    states = sa.table(
        "regions",
        sa.column("id", sa.Uuid()),
        sa.column("parent_id", sa.Uuid()),
        sa.column("code", sa.String()),
        sa.column("name", sa.String()),
        sa.column("level", sa.String()),
        sa.column("sort_order", sa.Integer()),
    )
    op.bulk_insert(
        states,
        [
            {
                "id": uuid5(_COUNTRY_ID, code),
                "parent_id": _COUNTRY_ID,
                "code": code,
                "name": name,
                "level": "state",
                "sort_order": order * 10,
            }
            for order, (code, name) in enumerate(_STATES.items(), start=3)
        ],
    )


def downgrade() -> None:
    op.drop_constraint("fk_user_settings_browse_region", "user_settings", type_="foreignkey")
    op.drop_column("user_settings", "browse_region_id")
    regions = sa.table("regions", sa.column("id", sa.Uuid()))
    op.execute(
        regions.delete().where(regions.c.id.in_([uuid5(_COUNTRY_ID, code) for code in _STATES]))
    )
