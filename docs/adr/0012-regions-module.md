# ADR 0012: Regions module

- Status: Accepted 2026-12-11 (owner).
- Changes: `system_design.md` 3.1 -> 3.2 (applied in place: §5.2, §5.3), `web-roadmap.md`
  (T-W2.01 scope), `backend/pyproject.toml` (`module-layers` contract).

## Context

Regions (country, state, area; seeded in 0010) are reference data that more than one module
needs:

- `activities` places venues in an area and filters activities by area, child areas included
  (T-W2.01).
- `users` validates the home area chosen in onboarding (T-W1.06).
- `recommend` measures distance from the home area's centroid (§11.1, T-W2.02).

§5.2 gives regions to `activities`. `users` sits below `activities` in the dependency layers
(§5.3, D-17), so it cannot call `activities.service`. T-W1.06 therefore read the `regions`
table with raw SQL from `users.repository`. That bypasses the module boundary that the
import-linter contracts are meant to keep.

§5.3 also did not list two dependencies the code already has, `auth -> users` and
`notifications -> rsvp, users`. The contract allows them (D-17), and PLAN.md tracked them as a
known gap until the next revision.

## Decision

1. A new module, `regions`, owns the `regions` table. It is read-only reference data:
   - listing regions;
   - finding the nearest area to a point;
   - the areas within a region;
   - whether an id is an area.

   It has no map, map SDK or geocoding (ADR 0010), and no writes. Seeds and migrations stay as
   they are.
2. `regions` imports no other module. `users` and `activities` use it only through
   `regions.service`. It is the bottom layer of the `module-layers` contract.
3. `GET /regions` keeps its path, response schema and cache header. The `RegionView` and
   `RegionList` component names do not change, so the generated client does not change.
4. The PostGIS column type `GeographyPoint` is used by both `regions` and `activities` (venue
   location). It moves to `core/database.py`, which is shared infrastructure.
5. §5.3 now lists `auth -> users`, `notifications -> rsvp, users`, `users -> regions` and
   `activities -> users, regions`.

## Consequences

- The raw SQL read in `users.repository` is removed. Every cross-module read of regions goes
  through a service.
- A new module that needs regions imports `regions.service`. `recommend` will use it for
  centroids in T-W2.02.
- No schema change and no API change.
- The `module-layers` contract test now expects `regions` at the bottom.

## Alternatives considered

- **Keep regions in `activities` and move `users` above `activities`.** This would invert
  §5.3: activities already imports users for account roles and the email-verification gate.
- **Keep the raw SQL read.** It works, but it hides a dependency the contracts cannot see.
- **Put regions in `core`.** `core` holds infrastructure with no domain tables, and regions are
  domain data.
