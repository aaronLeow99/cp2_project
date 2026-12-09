# T-W0.03 Regions and categories

Scope and acceptance: `web-roadmap.md` W0. Decisions: `t-w0.02.md` §9 (Q2).

## What changed

- Migration `0010_regions_categories`:
  - `regions` (country, state, area; area needs a centroid; country has no parent). Seeded from
    `database/seeds/0010_regions.sql`: Malaysia, Kuala Lumpur, Selangor, 18 KL and 18 Selangor
    areas. Centroids are approximate, entered by hand (no geocoding API).
  - `categories`: `is_pilot`, `icon` (lucide name), `cover_color_key` (CHECK: orange, green,
    blue, violet, teal, rose, amber, slate), `sort_order`, `is_active`. Seeded from
    `database/seeds/0010_categories.sql`: the 3 original categories keep their ids and are the
    pilot; 9 new ones. `name` is the English fallback; display names come from i18n by `code`
    (keys added in T-W1.03).
  - `venues.area_id`: added nullable, backfilled to the nearest area centroid
    (`ST_Distance`, tie broken by code), duplicates renamed, then `NOT NULL`.
    `venues.location` is nullable. Unique index `uq_venues_area_name (area_id, lower(name))`.
  - Seed files are frozen: a change needs a new seed file and a new migration.
- API (activities module, §5.2): public `GET /api/v1/regions`, `GET /api/v1/categories`
  (`Cache-Control: public, max-age=3600`). Regions omit centroids. Categories return active rows
  ordered by `sort_order`.
- `POST /activities` with a new venue (Android and the current web console): the server sets
  `area_id` to the nearest area of the given point. If that area already has a venue with the
  same name (case-insensitive), the existing venue is reused (its name, address and point are
  kept), so the Android contract does not change. The `422` with `details.existing_venue_id`
  belongs only to `POST /venues` in T-W3.01.
- `database/migrations/env.py`: optional `config.attributes["connection"]` so tests can migrate a
  scratch database; default behaviour unchanged.
- Test fixtures that build `Venue` directly now pass `area_id` (no assertion changed).

## Duplicate venue renames

Rule: inside one area, rows with the same `lower(name)` keep the lowest id unchanged; the others
get ` (2)`, ` (3)`, ... in id order. Every rename is logged by the migration
(`0010 renamed duplicate venue <id>: '<old>' -> '<new>'`).

| Database | Renamed |
|---|---|
| Local dev (`gatherx`, 1 venue: "adas" -> `my-sgr-setia-alam`) | none |

Downgrade does not restore renamed names.

## Validation

- `test_migration_0010.py`: empty DB -> 0009 -> duplicate venues -> 0010 (areas, `(2)`/`(3)`,
  logged renames, nullability) -> downgrade to 0009 -> upgrade to head.
- `test_regions_categories.py`: public endpoints, ordering, pilot ids, venue constraints,
  nearest-area assignment, and reuse of a same-name venue on the Android path (same `venue_id`).
- Full suite with `GATHERX_RUN_INTEGRATION=1`; ruff; mypy (1 pre-existing error); web and
  mobile tsc; OpenAPI snapshot and client regenerated.

## Open

- Category count: 12 (3 pilot + 9), confirmed by the owner (the earlier "13" was a miscount).
- Points far outside KL/Selangor are assigned to the nearest seeded area (dev venue "adas").
