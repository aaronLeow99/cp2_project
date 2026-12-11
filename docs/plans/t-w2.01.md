# T-W2.01 Activity read API ExecPlan (with the W2 overview)

Status: complete. Final owner decisions and verification are recorded in section 8.

## 1. W2 overview (roadmap order)

Exit (roadmap): filter Badminton in Petaling Jaya this weekend, open an activity, reload keeps
the filters.

| Order | Task | Scope | Depends on |
|---|---|---|---|
| 1 | T-W2.01 Activity read API | Extract the `regions` module (section 3). `GET /activities` gains area (with child areas), price and `q` filters (pg_trgm). Adds `public_slug` (migration and backfill) and lookup by slug. Non-members get a limited view (INV-20). Also: FieldError moves to `components/ui`, existing routes are lazy-loaded, and a dev-only demo seed. | T-3.02 search, T-W1.06 home area |
| 2 | T-W2.02 For You ranking | `GET /recommendations` behind a `Ranker` interface. v0 returns the soonest public activities in the user's pinned categories and home area. Records impressions and adds `POST /recommendations/events` (§11.2). New `recommend` module, so the import-linter layers change. | T-W2.01 filters; pinned categories (Q10) |
| 3 | T-W2.03 Cards and For You page | `ActivityCard` (web_architecture §10): the category icon and name always sit with the cover. The page has a search pill, region chip, tabs, category sections with "See all", and a right rail. Skeleton, empty and error states. Lazy route. | T-W2.01, T-W2.02 |
| 4 | T-W2.04 Explore | `user_category_prefs` (unless Q10 moves it): 3 pinned tabs, a `+` dialog (pin and unpin), dnd-kit reorder (keyboard too), area chips, filters in the URL. Lazy route; dnd-kit only in the dialog chunk. | T-W2.01, T-W2.03 card |
| 5 | T-W2.05 Search and area filter | `/search?q=`; the area picker goes state first, then area, from `/regions`, and defaults to the home area. An optional "Use my location" button rounds coordinates to about 1 km and falls back to the area centroid. | T-W2.01, T-W2.03 card |
| 6 | T-W2.06 Activity page | `/a/:slug`: time, area, venue (address and Maps link only for members), price, slots, waitlist, host. | T-W2.01 slug and limited view |

## 2. Context (read 2026-12-11)

- `GET /activities` (`ActivitySearch`) filters on `category_id`, `from_at`, `until_at`, a
  lat/lng/radius triple (Android), `mine`, `limit` and `cursor` (keyset on start, id).
  Results are published activities that have not started.
- `ActivityView` returns the venue with `address`, `latitude` and `longitude` to every signed-in
  user. It has no slug, no area and no seat counts.
- `GET /activities/{id}` takes a UUID only. It needs the participant or organiser account role
  and does not check membership.
- `activities` has no `public_slug`, `visibility` or `payment_note`. The roadmap puts
  `visibility` and `payment_note` in T-W3.01.
- `pg_trgm` is listed in system_design §4 but is not installed. `database/init/01_extensions.sql`
  and the test `scratch` fixture create only postgis and btree_gist.
- The `Region` model, `list_regions` and `nearest_area` all live in `activities`.
  `users.repository.is_area` reads `regions` with raw SQL because `users` sits below
  `activities` in the import-linter contract. This is the bypass that section 3 removes.
- Seat counts live in `rsvp` (`repository.counts`, one activity at a time). `activities` cannot
  import `rsvp`, so `main.py` already wires `ActivityRsvpHooks` (`change`, `withdraw`,
  `attendance`) into activities.
- INV-19 defines a member as a confirmed or offered RSVP, or the organiser. INV-20 says a viewer
  who has not joined gets no exact address and no `payment_note`.
- The frozen Android app only reads `venue.name` and `venue.address` (detail screen). It does
  not read `venue.latitude` or `venue.longitude`.
- Web: the entry chunk is 241.3 kB gzip (vite build, 2026-12-11). Per-package shares come from
  the source map, scaled to the real total:

  | Package | kB gzip | Only needed by |
  |---|---|---|
  | react-dom | 53.6 | all |
  | react-router | 30.8 | all |
  | zod | 23.4 | auth forms, onboarding |
  | i18next + react-i18next | 18.1 | all |
  | react-hook-form (+ resolvers) | 15.3 | auth forms, onboarding |
  | app shell, router, guards | 9.7 | all |
  | TanStack Query | 9.0 | all |
  | tailwind-merge | 8.9 | all |
  | qrcode.react | 5.8 | sign-in "Get the app" card |
  | auth pages, onboarding, status, shared schemas | about 8.6 | their routes |

## 3. Regions module (proposal, part of T-W2.01)

**Shape.** `gatherx.modules.regions` holds read-only area reference data. It has no map, no
geocoding and no writes.

- `models.py`: `Region` moves here unchanged. `Region` and `Venue` both use the column type
  `GeographyPoint`. `regions` cannot import it from `activities` (that would point upwards), and
  `activities` cannot import it from `regions.models` (that is blocked by `module-internals`).
  So `GeographyPoint` moves to `core/database.py`, which is shared infrastructure.
- `repository.py`: `list_regions` and `nearest_area` (moved from activities); `level_of(id)`;
  `areas_within(id)` (the area itself, or every area under a state or country).
- `service.py`: `list_regions`, `is_area`, `nearest_area`, `areas_within`. An unknown id raises
  `RegionNotFound`, which the routers turn into 422 `VALIDATION_FAILED`.
- `schemas.py`: `RegionView`, `RegionList`, `RegionLevel` move here with the same names, so the
  OpenAPI component names do not change.
- `router.py`: `GET /api/v1/regions`, same path, tag `activities` and cache header.
  `gen-client` must show no diff.

**Callers.**

- `users.service` calls `regions.service.is_area`. `users.repository.is_area` and its raw SQL
  are deleted.
- `activities.repository.add_venue` gets the area from `regions.service.nearest_area`.
- The area filter uses `regions.service.areas_within`.

**Contracts.**

- `module-layers` becomes `checkin | notifications` > `rsvp` > `activities | auth` > `users` >
  `regions`.
- The wildcard contracts (`module-internals`, `routers-in-main`) cover `regions` without edits.
- `test_import_contracts.py` expects `regions` as the bottom layer.
- One deliberate violation is tried and reverted: `regions` importing `users.service`.

**Files.**

- New: `modules/regions/{__init__,models,repository,service,schemas,router}.py`.
- Edited:
  - `activities/{models,repository,service,schemas,router}.py`
  - `users/{repository,service}.py`
  - `core/database.py`
  - `main.py` (mount the router)
  - `backend/pyproject.toml` (contract)
- Test imports of `Region` move from `activities.models` to `regions.models` in 6 files.
- No migration: the table and its FKs stay as they are.

**ADR 0012**, with system_design bumped to 3.2 (Q5): §5.2 gives regions its own row, and §5.3
gains `users -> regions`, `activities -> users, regions`, `auth -> users` and
`notifications -> rsvp, users`. The §5.3 Known issues line is removed.

**When:** the first code commit of T-W2.01, so the new area filter is written against
`regions.service` from the start.

## 4. T-W2.01 design

### 4.1 Migration `0014_activity_slug_search`

- `CREATE EXTENSION IF NOT EXISTS pg_trgm`. pg_trgm is a trusted extension (PG 13+), so the
  database owner can create it without superuser.
- Add `activities.public_slug char(10)` as nullable. Backfill it in Python with `secrets`
  (base62, retried on a duplicate). Then set it `NOT NULL`, add `UNIQUE`
  (`uq_activities_public_slug`) and
  `CHECK (public_slug ~ '^[0-9A-Za-z]{10}$')`.
- Add `ix_activities_title_trgm` as GIN on `title gin_trgm_ops`.
- Downgrade drops the index and the column. It keeps the extension, which is harmless and may be
  shared.
- Also: `database/init/01_extensions.sql` and the test `scratch` fixture create `pg_trgm`.

### 4.2 API (additive; Android keeps working)

- **Creating an activity** sets a slug drawn from `secrets` (base62, 10 characters). On a unique
  violation it retries up to 3 times inside a savepoint.
- **`GET /activities` new query fields.**
  - `area_id`: any region level, child areas included. An unknown id returns 422.
  - `price`: `free` or `paid`.
  - `q`: trimmed, 2 to 80 characters, matched case-insensitively as a substring of the title
    (`ILIKE`). `%`, `_` and `\` are escaped. The trigram index serves it.
  - Sort order and cursor do not change (soonest first). "Public only" means published and not
    started, because `visibility` only arrives in T-W3.01 (Q4).
- **`ActivityView` new fields.**
  - `public_slug`.
  - `venue.area_id`.
  - `confirmed_count` (confirmed plus offered) and `waitlist_count`. These come from one
    grouped query per page through a new hook in `ActivityRsvpHooks`, wired in `main.py` the
    same way as the others (Q1).
- **`GET /activities/{id}`** accepts a UUID or a slug. The OpenAPI path parameter changes from
  `uuid` to `string`, which is the same TypeScript type. An unknown or malformed value returns
  404 `ACTIVITY_NOT_FOUND`. A draft looked up by slug is still 404 for anyone but its owner.
  Other `{id}` endpoints keep UUID for now (Q3).
- **Limited view (INV-20, ADR 0013).** List and detail return the venue area centroid and a
  null address to non-members, including waitlisted and cancelled users. Hosts and confirmed
  or offered participants receive the venue address and point. Latitude and longitude retain
  their numeric types. T-W3.01 adds payment-note visibility.

### 4.3 Web (in T-W2.01 as the owner asked)

- `FieldError` moves to `src/components/ui/field-error.tsx`, and its test to `ui.test.tsx`.
  Imports change in 4 auth pages and `OnboardingPage`. `AuthLayout` and `AUTH_TITLE` are also
  imported across features by onboarding (Q8).
- `/login`, `/signup`, `/verify-email`, `/forgot-password`, `/reset-password`, `/onboarding`
  and `/status` move to React Router `lazy`. Every W2 page is lazy from its first commit.
- No new pages in T-W2.01. The client is regenerated.

### 4.4 First-screen estimate (entry chunk, kB gzip)

| State | Entry | First load of `/` (signed in) | First load of `/login` |
|---|---|---|---|
| Now | 241.3 | 241.3 | 241.3 |
| After the lazy split (T-W2.01) | about 189 to 193 | entry + about 1 | entry + about 52 (split across 2 files) |
| End of W2 (estimate) | about 192 to 197 | entry + 8 to 12 (For You chunk) = about 205 | unchanged |

- The split moves out zod, React Hook Form, qrcode.react, the auth and onboarding pages, and
  the status page (about 52 kB).
- The entry grows in W2 only from the shared query hooks and the region chip.
- dnd-kit (about 15 kB) loads only with the Explore pin dialog.
- The budget (WA §14) counts the entry chunk. Q7 asks whether to enforce it automatically.

### 4.5 Commits (each passes `pnpm check`; no Co-Authored-By)

1. `docs(adr): 0012 regions module`: the ADR, the PLAN.md decision and the Known issues line.
2. `refactor(regions): extract the regions module`: no behaviour change; `gen-client` diff empty.
3. `refactor(web): move FieldError to components/ui`: screenshots of the auth and onboarding
   pages.
4. `perf(web): lazy-load auth, onboarding and status routes`: entry size measured;
   screenshots.
5. `feat(activities): public slug and title trigram index`: migration 0014, slug on create,
   lookup by slug.
6. `feat(activities): area, price and text filters with seat counts`.
7. `feat(activities): limited view for non-members`.
8. `chore(dev): demo data seed`: section 5.
9. `docs(plan): close T-W2.01`.

### 4.6 Tests

- **Unit.**
  - Slug generator: a Hypothesis property test (always 10 base62 characters).
  - `q` escaping.
  - `ActivitySearch` validation for `price` and the `q` length.
  - The import contract test with `regions` at the bottom.
- **Migration.**
  - Upgrade from empty, and from 0013 with existing activities. Slugs are filled and unique,
    and the CHECK holds.
  - The index and extension exist.
  - Downgrade.
- **Regions.**
  - `/regions` response unchanged (existing test).
  - `areas_within` for a country, a state, an area and an unknown id.
  - Home area validation through the service.
  - `nearest_area` unchanged.
- **Filters.**
  - A state includes its areas; an area returns only itself.
  - `free` and `paid`.
  - `q` is case-insensitive, and `%` and `_` are matched literally.
  - Filters combined with cursor paging; drafts and past activities never appear.
- **Slug.**
  - Lookup by slug equals lookup by UUID.
  - Unknown and malformed values return 404.
  - A draft by slug returns 404 to non-owners.
  - A forced collision retries.
- **INV-20** (`test_inv20_non_member_sees_no_address`):
  - list and detail, for a non-member, waitlisted, cancelled, confirmed, offered and host
    viewer.
- **Seat counts.**
  - Correct counts.
  - Statement count fixed per page (an N+1 guard).
- **Android compatibility.** Existing tests pass unchanged. The OpenAPI diff contains only
  additions, the nullable venue fields and the path parameter type.
- **Web.** FieldError test; router tests wait for lazy routes; e2e and axe unchanged;
  `pnpm --filter web build` entry size recorded.

## 5. Dev-only demo seed (proposal)

- **Where.** `backend/scripts/seed_demo.py` sits outside `src/`. The Dockerfile copies only
  `src`, so the script never enters the image or a migration.
- **How to run.** `uv run python backend/scripts/seed_demo.py [--reset] [--seed N]`. A
  `make seed-demo` and `pnpm seed:demo` pair is optional (Q9).
- **Guard.** The script refuses unless the database host is `localhost`, `127.0.0.1`, `::1` or
  the compose service `postgres`, and `--i-am-on-dev` is passed. It prints what it will write
  before committing.
- **What it writes.** It uses ORM inserts in one transaction and creates no outbox events and no
  scheduled tasks, so no email, push or reminder goes out.
  - Demo users have emails `@demo.gatherx.localhost`, are verified and onboarded, and have
    random, unprinted passwords.
  - Ids are deterministic UUIDv5 for users and venues, so `--reset` deletes exactly the demo
    rows: activities and RSVPs of demo users, demo venues, demo users. The owner's own account
    is never touched.
- **Volume.**
  - Users: 10 hosts and 30 players. Names are common Malaysian combinations (Malay, Chinese,
    Indian), with no public figures.
  - Venues: about 16 venues in 10 seeded areas (Petaling Jaya, Subang Jaya, Cheras, Bangsar,
    Kepong, Shah Alam, Puchong, Mont Kiara, Bukit Jalil, Setapak).
  - Activities: about 60 published activities over the next 21 days, with dates relative to
    today so a re-run is always fresh.
  - About 60% of activities are in the pilot categories.
- **Realistic patterns.**
  - Times: badminton on weekday evenings 8 to 10 pm, futsal at 9 pm, hiking at 6:30 am on
    weekends, mahjong and board games on weekend afternoons.
  - Prices: badminton court splits RM 8 to 15, futsal RM 8 to 12, board games free to RM 5,
    hiking free.
  - Seats: fills from 20% to full, a few with a waitlist.
- **Example rows** (style, not final):
  - "Weeknight doubles, intermediate" at a community hall in SS3, PJ, Tue 8:30 pm, RM 12, 6/8.
  - "Futsal 5v5, need 2 more" in Kelana Jaya, Thu 9 pm, RM 10, 8/10.
  - "Catan and Splendor, beginners welcome" at a cafe in SS15, Sat 3 pm, free, 4/6.
- **Venue names: Q9.** I recommend descriptive, generic names in real neighbourhoods ("Taman
  Megah community hall", "SS15 board game cafe"). Addresses would be road-level with no house
  number, and there would be no real business names.
- **Tests** (`tests/backend/integration/test_seed_demo.py`):
  - the guard refuses a remote host;
  - a seed into the scratch DB produces the counts, all constraints hold, and no outbox or
    scheduled rows are created;
  - a re-run is idempotent;
  - `--reset` removes only demo rows.
- **Screenshots.** Playwright screenshots use mocked APIs, not this database. The W2 e2e
  fixtures get content in the same realistic style. The seed is for viewing with `make dev`
  (Q9).

## 6. Questions (anything outside the written roadmap acceptance)

1. **Seat counts in the read API** (`confirmed_count`, `waitlist_count`, a new RSVP read hook).
   Not in T-W2.01's text, but the cards and the activity page need them. Include them?
2. **Limited view on the existing endpoints.** `venue.address`, `latitude` and `longitude`
   become nullable and are `null` for non-members, including waitlisted users. Android will
   show an empty address line until the user joins. Acceptable?
3. **Slug on `{id}`: only `GET /activities/{id}` now.** §9.1 says every activity `{id}` accepts
   a slug. The rest would follow when the web needs them (W3), with a Known issues line.
4. **`visibility` stays in T-W3.01.** I would add to T-W3.01's acceptance that list and
   recommendations filter `visibility = 'public'`.
5. **ADR 0012 and system_design.** The ADR plus a Known issues line, with no system_design edit
   now, the same as the D-17 approach. Or bump system_design to v3.2 now?
6. **Lazy-load the existing routes in T-W2.01** (commit 4). Include it?
7. **Bundle budget check.** Add a small Node script (zlib, no dependency) that fails above
   250 kB, and run it in CI? That needs a new file and a CI edit.
8. **`AuthLayout` and `AUTH_TITLE`.** Onboarding also imports these from the auth feature.
   Move them to `src/app/layouts/AuthLayout.tsx` in the FieldError commit?
9. **Demo seed details.**
   - Location `backend/scripts/`.
   - Add `make seed-demo` and `pnpm seed:demo`?
   - Generic venue names (no real businesses)?
   - An optional `--join-as <username>` that books your account into 2 activities, so "Your
     next games" has content?
   - Share one data file with the e2e fixtures, or keep them separate (my recommendation:
     separate)?
10. **T-W2.02 and T-W2.04 order.** The v0 ranker uses "pinned categories", but
    `user_category_prefs` is created in T-W2.04. I recommend moving the table and
    `PUT /users/me/category-prefs` into T-W2.02, with default pins taken from the onboarding
    interests. T-W2.04 keeps the UI.
11. **Search page.** The sample has no Search artboard. I propose the For You header (search
    pill and region chip) above the Explore results grid ("Results for ... in Area", sorted by
    soonest).
12. **For You right rail.**
    - "Your next games" uses the existing `GET /users/me/rsvps`.
    - "Short a player?" links to Create, which is W3. LAYOUT.md says to hide controls that do
      nothing, so I would hide it until T-W3.01.

## 7. Decision log

Owner answers, 2026-12-11:

1. Add `confirmed_count` and `waitlist_count` (additive).
2. Final decision (a): hide the address and return the area centroid to non-members.
3. Only `GET /activities/{id}` accepts a slug.
4. `visibility` stays in T-W3.01; its acceptance now says list and recommendations show only
   `public`.
5. Bump system_design to 3.2 now with ADR 0012, add the missing §5.3 lines and remove that
   Known issues line.
6. Lazy-load the existing routes in T-W2.01.
7. Add the bundle check script (initial JS > 250 kB gzip fails) to the CI web job (CI edit
   approved).
8. Final decision: lazy layout route in `app/layouts/`; typography in `components/ui/`.
9. Demo seed: `make seed-demo` and `pnpm seed:demo`; venues named "place + facility type", no
   real businesses; `--join-as`; separate from the e2e mocks; common Malaysian names, no public
   figures.
10. `user_category_prefs` and its endpoint move to T-W2.02 (default pins = onboarding
    interests); roadmap updated.
11. Search page layout as proposed.
12. Hide "Short a player?" until W3.

Screenshots for UI commits use the demo data at 375, 768, 1440, light and dark; the sign-in
page in light only.

## 8. Progress and differences from the plan (2026-12-11)

Done and pushed, in this order (the backend commits came first so the seed could use the slug
column):

- `docs(adr): 0012 regions module`
- `refactor(regions): extract the regions module`
- `feat(activities): public slug and title trigram index`
- `feat(activities): area, price and text filters with seat counts`
- `chore(dev): demo data seed`
- `refactor(web): move FieldError to components/ui`
- `perf(web): lazy-load auth, onboarding and status routes`

Differences:

- **Slug format test.** No Hypothesis in the backend dependencies, so the slug property test
  is a 5000-draw loop instead (no new dependency).
- **pg_trgm in tests.** The test `scratch` fixture still creates only postgis and btree_gist,
  so the from-empty migration test proves 0014 creates pg_trgm itself. The compose init script
  creates it too, for fresh volumes.
- **Slugs in tests.** `Activity.public_slug` has a model default (`new_public_slug`), so test
  fixtures that insert activities through the ORM keep working. The service still sets the slug
  explicitly and draws again on a collision.
- **Write responses.** `confirmed_count` and `waitlist_count` on create, update, publish and
  cancel use the same hook. A just-created activity reports 0 and 0, which holds until T-W3.01
  adds `host_plays`.
- **mypy.** `make lint-backend` and `pnpm lint:backend` now also run mypy on `backend/scripts`.
- **Sign-in screenshots.** The screenshot spec skips dark for sign-in (owner: light only). The
  auth and onboarding screens show no activity data, so their screenshots still use the mocked
  API; demo-data screenshots start with the first activity page (T-W2.03).

Final decisions implemented on 2026-12-11:

- `086e999` implements ADR 0013 in the list and detail endpoints. PostgreSQL tests cover host,
  confirmed, offered, waitlisted, cancelled and unaffiliated viewers. Android typecheck passed.
- `9fc4356` shares a lazy layout route between auth and onboarding. The QR library is in the
  AuthLayout chunk. Initial JS measures 189.67 kB gzip (budget 250 kB). The screenshot suite
  produced 66 images in `frontend/web/screenshots/9fc4356/`.
- [CI for the pushed commits](https://github.com/aaronLeow99/cp2_project/actions/runs/48694156930)
  passed both foundation and web. Local checks passed with 239 backend tests, 340 Web unit
  tests, and 126 Playwright cases including screenshot captures. Six dark sign-in captures
  were skipped by the approved light-only sign-in policy.
