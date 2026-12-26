# GatherX System Design

- Location in repo: `docs/architecture/system_design.md`
- Version: 3.27 (owner decisions 2026-12-26: ADR 0031 accepted for the optional activity photo
  banner, **Approved, not built**, with `media` below `activities`, `activities.cover_media_id`,
  1600×900 sRGB WebP and `/media/cover/{id}.webp`; D-45 permanently cuts MFA, Google sign-in,
  sessions list, email change, QR/GPS check-in, and the formal online experiment module — research
  consent flow T-W8.08, online experiment arms/interventions, and research exports — leaving
  completed offline research unaffected).
  Previous: 3.26 (2026-12-26, T-W8.04 PR 2, ADR 0030 addendum, migration 0043: teams from the levels
  are built, with the `grouping` module, three team endpoints, their error codes, a
  roster token, a limit on suggestions and the `teams_confirmed` chat notice. Results and ratings are
  still approved, not built).
  Previous: 3.25 (owner decision 2026-12-25, ADR 0030, approved before it is built: teams with
  match results and hidden OpenSkill ratings, INV-09 back, INV-31 new, §6.7 and the team endpoints
  rewritten).
  Previous: 3.24 (owner approval 2026-12-25, ADR 0028 addendum, migration 0042: the backend of
  account deletion with the `account` module, account rows in the RSVP lock order, venue addresses
  that can be cleared, `HOSTING_NOT_ENDED`, and the `resume-account-deletions` schedule).
  Previous: 3.23 (owner decisions 2026-12-24, ADR 0027 and ADR 0028, all approved before they were
  built: a browse region kept on the server instead of the home area, For You from interests in the browse
  region with new ranker and feature versions, a profile location, account deletion with no grace
  period, INV-30 for immediate refusal of a deleted or deactivated account, the username change
  rule).
  Previous: 3.22 (owner decisions 2026-12-23, PR 6: activity and RSVP levels built as text, the
  activity level never null with All levels by default, INV-29 for who sees an RSVP level, the
  `level_changed` chat notice, the level endpoint and error codes, feature schema v2, `asks_level`
  on every activity response, and the ADR 0020 amendment: a notice the worker posts takes its
  posting time, read after the chat lock).
  Items tagged **Approved, not built** are decided but not in the code yet.
  Previous: 3.21 (owner approval 2026-12-22, D-30, ADR 0026: one user type with no roles and no
  admin UI, a server CLI, twelve broad categories, activity and RSVP levels, no badges, RQ3 online
  on RSVP levels, INV-09 retired, INV-13 and INV-26 amended, SQL construction rules in §15.5).
  Before: 3.20 (owner approval 2026-12-21, D-24, ADR 0024: Bayesian RQ2 production risk score).
  Previous: 3.19 (owner approval 2026-12-21, D-06/D-09/D-22/D-23: offline metrics,
  self-only attendance rate, RQ3 local search and three-layer RQ2 evaluation).
  Previous: 3.18 (owner approval 2026-12-19, T-W5.01, ADR 0022: `email` and `in_app` notification
  channels, one rules table, plain deep links instead of one-click tokens, removal by the host
  added to INV-24, `notifications` columns `schedule_version` and `research_snapshot_at`, status
  `delivered`, `user_settings.email_notifications` served). Previous: 3.17 (owner approval
  2026-12-18, T-W4.05, ADR 0011 addendum: a poll vote counts only
  while its voter holds a seat, votes can be withdrawn, `chat_polls.revision`,
  `POLL_LIMIT_REACHED`), 3.16 (owner approval 2026-12-18: chat messages carry read-time
  `sender_name` and `sender_is_organiser`, not columns), 3.15 (T-W4.03, ADR 0020 amendment: generic
  cancellation notice, four system notices), 3.14 (T-W4.02, ADR 0021: WebSocket invalidation), 3.13
  (T-W4.01, ADR 0020: REST chat), 3.12
  (T-W3.07, ADR 0019: gear checklist), 3.11
  (T-W3.05, ADR 0018: activity sharing and join attribution), 3.10
  (T-W3.04, ADR 0017: activity visibility and invitations), 3.9
  (T-W3.03, ADR 0016: host management and cancellation), 3.8 (owner approval 2026-12-17, T-W3.02: join `source` and `impression_id` on the RSVP
  history row, `ActivityView.viewer`). Previous: 3.7 (owner decisions 2026-12-16 and 2026-12-17,
  T-W3.01: venue names scoped to their creator, nearby search by area centroid, the host-seat
  rule), 3.6 (owner decision
  2026-12-16, T-W2.06: no `venues.maps_url` column; the Maps link is built when an activity is
  read), 3.5 (ADR 0015: transaction hardening), 3.4 (ADR 0014: recommendation snapshots and attribution), 3.3 (ADR 0013: limited venue coordinates; 3.2 = ADR 0012: regions module; §5.3 lists auth and notifications. 3.1 = ADR 0011:
  attendance badges, gear checklist, group polls; 3.0 = ADR 0010: web-first client, share
  links, map-free locations)
- Status: **Frozen**, except items marked `PENDING D-xx` (see PLAN.md Decisions)
- Change policy: no edits without a new ADR in `docs/adr/`. Bump the version on every change.
- Agents: read only the sections your task references. Invariants (`INV-xx`) are in §8.
- Web frontend: `docs/architecture/web_architecture.md`. Web task order: `docs/plans/web-roadmap.md`.

---

## 1. Scope

### 1.1 Product

| Client | Users | Purpose |
|---|---|---|
| Web app (built first) | Users (any user can host) | Discover, create activities, RSVP, waitlist, group chat with polls, gear checklist, calendar, notifications, profile with activity statistics, share links, settings |
| Android app (Expo, rebuilt in A1, ADR 0025) | Users | The web's features on a phone, same API |
| Server CLI (ADR 0026, T-W8.05) | The owner, on the server | Deactivate an account, take down an activity, audit attendance. **Approved, not built** (experiment freeze and pseudonymised research exports will not be built, D-45) |

There is one user type (ADR 0026). Any user with a verified email can create an activity and
becomes that activity's host (`organiser_id`). Host is a relation to one activity, never an
account role (D-12). The names `organiser_id`, `is_organiser`, `sender_is_organiser` and the label
source `organiser` are kept and mean the host. There is no admin UI and no reporting or blocking.

Categories (ADR 0026, PR 5): twelve top-level categories with no subtypes: Sports, Tabletop
Games, Video Games, Outdoor & Adventure, Fitness & Wellness, Music & Performance, Arts & Crafts,
Food & Drink, Learning & Workshops, Social & Meetups, Volunteering, Culture & Trips. Each says
whether it asks for a level (`categories.asks_level`). **Pilot categories**
(`categories.is_pilot`): Sports and Tabletop Games (online experiments will not be built, D-45;
`categories.is_pilot` remains in the schema as an unused flag). Migration 0036 moved the activities, interests and pins of the twelve narrow categories
of migration 0010 into them (owner's mapping, 2026-12-23) and deleted the narrow ones.

Languages: en, zh-CN, ms. Region: Malaysia (Kuala Lumpur, Selangor first). No map UI:
locations are a region list plus a venue address.

### 1.2 Research questions

- **RQ1** Recommendation: does weighted ranking with MMR diversification beat baselines?
- **RQ2** Attendance: does a risk-based intervention policy reduce no-shows compared with standard reminders?
- **RQ3** Team formation: how do snake-start local search and GA compare with simpler
  baselines, and how close do their solutions come to CP-SAT?

### 1.3 Non-goals

iOS, app store release, payment processing (price is shown, never collected), microservices,
Kubernetes, Kafka, GraphQL, vector databases, deep learning recommenders, learning-to-rank,
uplift modeling, MLOps platforms, async SQLAlchemy, map UI and geocoding or maps APIs,
web push, voice or video, images or files in chat, third-party trackers.

---

## 2. Principles

### 2.1 Architecture principles

1. **PostgreSQL is the source of truth.** Redis never holds the only copy of business state.
2. **Feature-first modules.** Each module owns its data, rules and public service interface.
3. **Transaction-first.** RSVP, waitlist and cancellation have explicit transaction boundaries.
4. **Idempotency-first.** Every retryable operation tolerates duplicate execution.
5. **API-first.** The OpenAPI document generated from FastAPI is the HTTP contract.
6. **Reproducible research.** Every experimental decision stores version, input, time and outcome.
7. **Progressive complexity.** Add infrastructure only when a measured problem requires it.

### 2.2 Engineering strategy

Vertical slices: each phase delivers one flow from UI to API to database to tests.
Correctness-critical logic is test-driven (concurrency, state machines, algorithms).

### 2.3 Architecture decision records

ADRs 0001 to 0009 were never written as files (T-0.06, deferred: they will not be written). Their
decisions are recorded here and in the sections named; 0010 onwards are files in `docs/adr/`.

| ADR | Decision | Reason |
|---|---|---|
| 0001 modular monolith | One FastAPI application with modules (§3, §5) | One developer and one server. A single deployment is simpler, and import rules keep module boundaries (rationale recorded 2026-12-22). |
| 0002 feature-first structure | Each module owns its data, rules and service (§2.1, §5.1) | Files that change together stay together, so a feature can be understood in one place (rationale recorded 2026-12-22). |
| 0003 PostgreSQL source of truth | Redis never holds the only copy (§2.1, INV-17) | Constraints and locks keep seat counts correct. Losing Redis must not lose data (rationale recorded 2026-12-22). |
| 0004 synchronous SQLAlchemy | Sync DB access; async handlers use a thread pool (§1.3, §5.4) | Synchronous code is simpler to write, test and debug, and the expected load is small (rationale recorded 2026-12-22). |
| 0005 transactional outbox | Side effects recorded in the same transaction (§5.4, §10.1, INV-06, INV-07) | An event is saved in the same transaction as the change, so a crash cannot lose it (rationale recorded 2026-12-22). |
| 0006 capacity-safe waitlist | confirmed + offered <= max_players (§7.2, INV-01 to INV-05) | An offered seat counts towards capacity, so one seat is never given to two people (rationale recorded 2026-12-22). |
| 0007 independent experiments | E-RQ2 and E-RQ3 assigned independently (§14.1) | Both main effects are estimated from the same activities (§14.1; online pilot experiments will not be built, D-45; offline research unaffected). |
| 0008 model version freeze | Configs, models and ranker versions frozen during the pilot (§11.1, §12.5, §14.5) | Prospective evaluation needs fixed versions (§12.5; online pilot freeze will not be built, D-45; offline research configs stay immutable). |
| 0009 single-server deployment | One VM with Docker Compose (§16.1) | The expected load is small and the budget is zero. The accepted cost is downtime if the server fails, and for the short tester round without backups, possible data loss (rationale recorded 2026-12-22). |

```
0010-web-first-participant-client   0021-websocket-invalidation
0011-badges-gear-polls              0022-notification-channels
0012-regions-module                 0023-profile-media-authorization
0013-limited-venue-coordinates      0024-rq2-bayesian-risk-score
0014-recommendation-snapshots       0025-android-rebuild
0015-transaction-hardening          0026-one-user-type-categories-levels
0016-host-management-cancellation   0027-browse-region-and-for-you
0017-activity-invites               0028-account-deletion
0018-activity-sharing               0029-shortfall-warning
0019-gear-checklist                 0030-teams-and-hidden-ratings
0020-chat-access-and-retention      0031-activity-photo-banner
```

ADR 0010 and ADR 0011 are superseded in part by ADR 0026.

---

## 3. Architecture overview

```
 [Web app: React + Vite]             [Android App: Expo RN, A1 rebuild]
        |  HTTPS + WSS                        |  HTTPS + WSS
        +-------------------+-----------------+
                            v
  +----------------------------------------------------------+
  | Nginx: TLS, HSTS, CSP, limit_req, X-Request-ID, WS upgrade|
  |   /            static web app (SPA fallback)              |
  |   /share/      activity share renderer (Open Graph)        |
  |   /media/      processed images (read-only volume)        |
  |   /api/v1 /ws  FastAPI                                    |
  |   /download/   APK                                        |
  +------+-------------------------------------+-------------+
         |
         v
  +----------------------------------------------------------+
  | FastAPI modular monolith (Uvicorn)                       |
  +------+--------------------------+------------------------+
         |                          |
  +------v--------+        +--------v------------------+
  | PostgreSQL 16 |        | Redis 7 (noeviction)      |
  | + PostGIS     |        | broker, pub/sub, WS tickets|
  | + btree_gist  |        | rate limit, small TTL cache|
  +------^--------+        +--------^------------------+
         |                          |
  +------+--------------------------+------------------------+
  | Celery workers (queues: default, notifications, compute)  |
  | Celery Beat (exactly one instance)                        |
  +---------------------------+-------------------------------+
                              v
  External: SMTP, Expo Push -> FCM (Android only), Open-Meteo

  Offline (laptop): research/ simulation, pipelines, benchmarks, model training
```

---

## 4. Technology stack

Pin exact versions when Phase 1 starts. Lock files: `uv.lock`, `pnpm-lock.yaml`.

| Layer | Choice |
|---|---|
| Web | React 19, Vite, TypeScript strict, React Router, Tailwind CSS v4, shadcn/ui (Radix). Full list: `web_architecture.md` §2 |
| Mobile (frozen) | Expo, React Native, TypeScript, Expo Router, NativeWind, expo-notifications, expo-location, expo-camera, expo-secure-store |
| Frontend shared | pnpm workspaces, TanStack Query, Zustand, React Hook Form + zod (forms only), openapi-typescript + openapi-fetch |
| Backend | Python 3.14, FastAPI, Uvicorn, Pydantic v2, pydantic-settings, SQLAlchemy 2.0 sync, psycopg 3, GeoAlchemy2, Alembic, PyJWT, pwdlib (Argon2id), HTTPX, structlog, Pillow (image re-encode), icalendar (.ics) (`pyotp` not used, D-45) |
| Async | Celery, Celery Beat, Redis 7 |
| Data | PostgreSQL 16, PostGIS, btree_gist, pg_stat_statements, pg_trgm (activity search) |
| ML / research | NumPy, pandas, scikit-learn, LightGBM, CatBoost, SHAP, openskill (offline research; online for teams, ADR 0030, **Approved, not built**), OR-Tools CP-SAT, pymoo (optional), SciPy, statsmodels, joblib, Hypothesis, Jupyter |
| Ops | Nginx, Docker Compose, Let's Encrypt, GitHub Actions, Sentry, external uptime monitor |
| Quality | Ruff, mypy, ESLint, Prettier, tsc, pytest, Vitest, Testing Library, MSW, Playwright, axe-core, jest-expo and Maestro (mobile, frozen) |

Removed: react-leaflet (no map UI).

---

## 5. Backend structure

### 5.1 Module standard

```
modules/<name>/
  router.py         HTTP/WS entry, auth dependencies, request/response mapping
  service.py        use cases, business rules, transaction control
  repository.py     queries and persistence (flush only, never commit)
  models.py         SQLAlchemy ORM
  schemas.py        Pydantic request/response models
  state_machine.py  legal transitions (only where a lifecycle exists)
  exceptions.py     domain exceptions mapped to error codes
  tasks.py          Celery task wrappers that call the service (optional)
```

Simple modules omit unused files.

### 5.2 Modules

| Module | Owns |
|---|---|
| auth | credentials, tokens, email verification, password reset and change (MFA, sessions list and email change will not be built, D-45) |
| users | profile, usernames, interests, category pins, settings, consent (research consent flow T-W8.08 will not be built, D-45), devices |
| regions | countries, states and areas: read-only reference data, no maps (ADR 0012) |
| activities | categories, venues, activities, activity_invites, activity_invite_redemptions, announcements |
| rsvp | registrations, capacity, waitlist, offers, RSVP levels, user reminders |
| checkin | host manual attendance verification, attendance labels, verification reminders (QR and GPS check-in will not be built, D-45) |
| chat | messages, polls and votes, read state, mute, access derivation from RSVP |
| gear | gear checklist items, personal ticks, shared-item claims |
| notifications | scheduling, delivery (in-app, email, push), receipts |
| share | public preview payloads, Open Graph rendering, click counts |
| media | uploads, image processing, storage paths (avatars, banners, and activity covers under ADR 0031, **Approved, not built**) |
| recommend | candidates, ranking, requests, impressions |
| prediction | activity-level shortfall warning (ADR 0029, built in #108; scheduled predictions and online interventions will not be built, D-45) |
| grouping | suggested and confirmed teams (T-W8.04, ADR 0030); match results and hidden ratings (**Approved, not built**) |
| experiment | **Will not be built (D-45).** (Online experiments, configs, assignments and freezing cut; completed offline research unaffected) |
| analytics | read-only projections, profile statistics (pseudonymised research exports will not be built, D-45) |
| account | deleting an account: the request and the cleanup, through the services of the modules that own the data (ADR 0028) |
| cli | the owner's server commands (ADR 0026, T-W8.05): deactivate an account, take down an activity, attendance audit; every run logged in `audit_logs`. **Approved, not built** (experiment freeze and pseudonymised research exports will not be built, D-45) |

### 5.3 Dependency rules

```
regions    (imports no module; ADR 0012)
users      -> regions
auth       -> users
activities -> users, regions, media (ADR 0031, **Approved, not built**)
rsvp       -> activities
checkin    -> rsvp
notifications -> activities, rsvp, users
chat       -> activities, rsvp
gear       -> activities, rsvp
share      -> activities, users, rsvp (read-only)
media      -> users (below `activities` under ADR 0031, **Approved, not built**)
recommend  -> users, activities, rsvp, regions (never observes RSVP writes; ADR 0014; `experiment` will not be built, D-45)
prediction -> users, activities, rsvp, checkin (labels) (`experiment` will not be built, D-45)
grouping   -> users, activities, rsvp (ADR 0030); checkin (labels) once results are built
account    -> every module that keeps a person's data (users, auth, activities, rsvp, chat, gear,
              media, notifications, recommend, share, and grouping once it keeps ratings); no module
              imports it
analytics  -> read-only views across modules
cli        -> the services it calls (users, activities, checkin, analytics)
```

- No cycles. Reverse-direction effects go through outbox events.
- `ml/` depends on nothing in the app. The app calls `ml/` with plain data.
- `integrations/` is the only place that performs external network I/O.
- Worker tasks call services; they never reimplement business logic.

### 5.4 Transactions and I/O

- One transaction per use case, opened by the service.
- No external network call inside a transaction (INV-06).
- Sync DB access only from sync code. Async handlers use `run_in_threadpool`.

#### RSVP lock order (L1)

Take at most one activity row lock, first. Acquire the required RSVP user
transaction advisory locks in ascending signed key order before writing RSVPs.

Hold the account of whoever the transaction writes for with `FOR KEY SHARE` on its `users` row,
after the activity (ADR 0028). It is the lock a foreign key to the account takes anyway: many
transactions can hold it together, and only a deletion, which takes `FOR UPDATE`, waits for it.
Never take `FOR UPDATE` on an account together with an activity lock.

Publishing an activity or moving it to another time reads its venue with `FOR SHARE`, after the
activity. Clearing the venue addresses of deleted accounts locks those venues `FOR UPDATE` in id
order, without an activity lock, and only then checks, in a second statement, that no activity
that has not ended needs them (ADR 0028).

| Operation | User keys after locking the activity | Accounts held (`FOR KEY SHARE`) |
|---|---|---|
| Create an activity or a venue | No activity lock, no user advisory lock | The creator |
| Join or accept | The joining or accepting user | The same user |
| Leave, removal by the host, or expiry of an occupied place | Waitlisted users who may be promoted | The user who leaves by themselves; each user promoted, who is skipped when the account is not active |
| Time change | Every active RSVP user | The host |
| Capacity increase | Waitlisted users who may be promoted | The host; each user promoted, as above |
| Publish, host cancel | No user advisory lock | The host |
| Upload, replace or delete an activity cover photo (ADR 0031, **Approved, not built**) | No user advisory lock | The host |
| Read or suggest teams | No user advisory lock; `FOR SHARE` on the activity | None |
| Confirm teams; enter or clear a result (**Approved, not built**) | No user advisory lock | The host |
| Attendance writes, reminder lookup | No user advisory lock | None beyond the foreign keys |
| Any notification written with one of these | None added | Its recipient; an account that is not active gets no notification |
| Chat message or system notice | No user advisory lock; `FOR UPDATE`, the clock read after it (ADR 0020 amendment) | None beyond the foreign keys |
| Delete an account | No activity lock, no user advisory lock | `FOR UPDATE` on that account, then its username key |
| Cleanup of a deleted account | One activity per transaction; a place is given up as for a leave | Each user promoted |

Applying a result to the ratings (ADR 0030, **Approved, not built**) locks no activity. It locks the
activity's `team_formations` row, then holds the accounts in ascending id order, skipping those that
are not active, and then locks their `skill_ratings` rows in the same order.

For a `40P01` deadlock, RSVP join, accept, cancel and expiry plus activity update
and transition retry once after rollback. Attendance listing uses a plain read.

#### Data ownership

A module writes its own tables. Cross-module writes go through the owning service.

| Owner | Tables in the current baseline |
|---|---|
| activities | activities, categories, venues |
| auth | email_tokens, refresh_tokens |
| checkin | attendance_events, attendance_labels |
| gear | gear_items, gear_checks, gear_claims |
| grouping | team_formations, team_members |
| notifications | notifications |
| outbox | outbox_events, scheduled_tasks |
| recommend | recommendation_requests, recommendation_candidates, recommendation_impressions |
| regions | regions (shared reference data) |
| rsvp | rsvps, rsvp_status_history, rsvp_request_receipts |
| users | users, user_interests, user_category_prefs, consent_records, device_tokens, username_history |

New outbox producers use its insertion helper. The existing RSVP, notification
and check-in raw SQL producers migrate in T-W7.05.

---

## 6. Data model

Conventions: UUID primary keys; `created_at`/`updated_at` as `timestamptz` UTC;
enums as PostgreSQL enums or CHECK constraints; FKs `NOT NULL` unless stated.
Phase markers: **P0** core, **P1** after core, **P2** stretch.

Extensions: `postgis`, `btree_gist`, `pg_stat_statements`
(requires `shared_preload_libraries = 'pg_stat_statements'`).

### 6.1 Identity (P0)

```
users              id, email (stored lowercase, UNIQUE), email_verified_at NULL,
                   password_hash NULL  -- NULL only for deleted tombstones (Google sign-in will not be built, D-45)
                   username (stored lowercase, UNIQUE, ^[a-z0-9_]{3,20}$), username_changed_at NULL,
                   -- changeable once every 30 days (built: #105 backend, #112 web, #111 Android)
                   display_name, bio (<= 160 chars) NULL, avatar_media_id NULL, banner_media_id NULL,
                   home_area_id NULL  -- regions row with level = area; no longer asked or used for
                                      -- browsing (ADR 0027); kept for legacy rows
                   profile_location_id NULL  -- migration 0041 (ADR 0027, built: #105 backend,
                                             -- #112 web, #111 Android): a region id, an area at
                                             -- the finest, shown on the profile
                   home_point geography(Point,4326) NULL  -- Android only, rounded to ~1 km
                   account_status (active|disabled|deleted), created_at, updated_at,
                   deleted_at NULL, cleanup_finished_at NULL   -- migration 0042, ADR 0028
                   -- a deleted account stays as a tombstone: every personal column above is NULL
                   -- (CHECK ck_users_personal_data); email, password_hash and display_name are NULL
                   -- only for it
user_interests     user_id, category_id                                    PK(user_id, category_id)
                   -- no roles table (migration 0034 dropped user_roles, ADR 0026, PR 3) and no
                   -- self_skill (migration 0037 dropped it, ADR 0026, PR 6)
user_category_prefs user_id, category_id, position   PK(user_id, category_id)  -- pinned Explore tabs
user_settings      user_id PK, locale (en|zh-CN|ms), theme (system|light|dark),
                   profile_visibility (everyone|members|private) DEFAULT 'everyone',
                   invite_policy (everyone|played_with|nobody) DEFAULT 'everyone',
                   email_notifications bool DEFAULT true,   -- non-critical email only (INV-24)
                   extra_reminder_offsets int[] DEFAULT '{}'  -- minutes before start, from {30, 60, 180}
                   browse_region_id NULL  -- migration 0040 (ADR 0027, built: #97 backend,
                                          -- #106/#109 web, #110 Android): country, state or area;
                                          -- NULL = all of Malaysia; seen only by its owner
username_history   old_username UNIQUE, user_id, changed_at   -- old names redirect for 90 days, only
                   -- for a viewer who may see the profile; others get the same 404. Old names stay
                   -- reserved for good and never go to anyone else. When the account is deleted its
                   -- name is added here and no name of it redirects any more (D-39, ADR 0028)
consent_records    id, user_id, consent_type (terms|research), consent_version,
                   granted_at, withdrawn_at NULL  -- existing table (0003); research consent flow (T-W8.08) will not be built (D-45)
refresh_tokens     id, user_id, family_id, token_hash UNIQUE, expires_at,
                   revoked_at NULL, replaced_by_id NULL  -- sessions list columns (user_agent, last_used_at) will not be built (D-45)
email_tokens       id, user_id, purpose (verify_email|reset_password; change_email unused, D-45), token_hash UNIQUE,
                   new_email NULL (unused, D-45), expires_at, used_at NULL
device_tokens      id, user_id, expo_token UNIQUE, push_capable, last_seen_at, revoked_at NULL  (Android)
-- user_mfa, mfa_recovery_codes, auth_identities: will not be built (D-45)
media_files        id, owner_id, kind (avatar|banner; plus activity cover under ADR 0031, **Approved, not built**),
                   path, width, height, bytes, created_at
                   -- ADR 0031 (migration uses next available number at merge time): 1600x900 sRGB WebP cover photo
```

### 6.2 Regions, categories and activities (P0, announcements P1)

```
regions            id, parent_id NULL, level (country|state|area), code UNIQUE (e.g. my-kl-bangsar),
                   name, centroid geography(Point,4326) NULL, sort_order     -- seeded, no geocoding API
categories         id, code UNIQUE, name, is_outdoor, is_pilot bool,
                   asks_level bool,   -- ADR 0026, migration 0036
                   icon, sort_order, is_active
                   -- display names come from i18n files keyed by code; `name` is the English fallback
venues             id, name, address NULL, area_id NOT NULL, created_by, superseded_at NULL,
                   -- address is NULL only when superseded and cleared after its creator deleted the
                   -- account (CHECK ck_venues_address, ADR 0028 addendum)
                   location geography(Point,4326) NULL,   -- optional; without it, area centroid is used
                   GiST(location); UNIQUE(created_by, area_id, lower(name))
                   -- no maps_url column: the Maps link (a Google Maps search, no API key) is built
                   -- from the venue name and address when an activity is read, and returned only
                   -- with the address, to the host and confirmed or offered participants (INV-20)
activities         id, public_slug char(10) UNIQUE NOT NULL (random base62, never sequential),
                   organiser_id, category_id, venue_id, title, description,
                   visibility (public|unlisted|invite_only) DEFAULT 'public',
                   opened_to_public bool DEFAULT false,
                   time_range tstzrange, min_players, max_players, waitlist_capacity,
                   fee_minor_units int, currency char(3) DEFAULT 'MYR', payment_note NULL,
                   level (all_levels|beginner|intermediate|advanced) NOT NULL DEFAULT 'all_levels'
                   -- ADR 0026, migration 0037: replaces skill_min, skill_max; every category,
                   -- All levels by default; older activities became All levels
                   status (draft|published|cancelled|completed),
                   cover_media_id NULL REFERENCES media_files(id) ON DELETE SET NULL
                   -- ADR 0031 (**Approved, not built**; migration uses next available number at merge time):
                   -- optional host cover photo, partial UNIQUE where non-null; cleared on cancel and host account deletion
                   version int,           -- optimistic concurrency, bumped on every edit
                   cancellation_reason text NULL, cancelled_after_start bool DEFAULT false,
                   schedule_version int DEFAULT 1,   -- bumped when time_range or venue changes
                   created_at, updated_at, cancelled_at NULL
                   CHECK min_players > 0; CHECK max_players >= min_players;
                   CHECK fee_minor_units >= 0; CHECK waitlist_capacity >= 0;
                   CHECK NOT isempty(time_range)
                   GiST(time_range); INDEX(status, organiser_id); INDEX(category_id, status);
                   trigram INDEX(title)
activity_invites   id, activity_id, token_hash UNIQUE (SHA-256), created_by, expires_at,
                   max_uses NULL, use_count DEFAULT 0, revoked_at NULL
activity_invite_redemptions  invite_id, user_id, PRIMARY KEY (invite_id, user_id)
announcements      id, activity_id, author_id, body, created_at              (P1)
```

- Slots = `max_players`; fee 0 = free; waitlist exists when `waitlist_capacity > 0`.
- Price is information only. After a participant confirms, the fee may stay the same or decrease.
  Category and currency are fixed after publication. Payment notes are visible to confirmed
  participants and the host (INV-20).
- Persist cancellation_reason and cancelled_after_start in the activity cancellation transaction.
  A host may cancel before the start. Between the start and the verification deadline, cancel
  only with a reason and a declaration that the activity did not take place, and only before
  any check-in or host verification. The signed-in cancelled detail may show the reason to
  everyone who can open it. Share previews, Open Graph and iCalendar omit it (D-08).
  (`cancelled_after_start` stays in the schema; research exports will not be built, D-45.)
- Venue names are unique per creator and area, case-insensitively. Suggest venues in the selected area only if the viewer created them or they were used in an activity the viewer hosted or participated in as a confirmed or offered member. Apply the same permission to explicit venue IDs on create and edit.

### 6.3 Participation and attendance (P0)

```
rsvps              id, activity_id, user_id,
                   status (waitlisted|offered|confirmed|cancelled|expired|withdrawn),
                   attendance_status  -- cache of latest label, written in same tx (INV-11)
                   time_range tstzrange  -- copied from activity, updated in same tx
                   queued_at, confirmed_at, offer_expires_at, cancelled_at,
                   cancellation_reason, is_organiser bool DEFAULT false,
                   level (beginner|intermediate|advanced) NULL, level_at NULL  -- ADR 0026,
                   -- migration 0037: given when joining or entering the waitlist if the category
                   -- asks (never for the host seat); the participant may change it until the start;
                   -- NULL for RSVPs from before 0037 (shown as Not set, never guessed); seen only by
                   -- the participant and the host (INV-29)
                   invite_id NULL, referred_by_user_id NULL, version
                   UNIQUE(activity_id, user_id)
                   EXCLUDE USING gist (user_id WITH =, time_range WITH &&)
                     WHERE (status IN ('confirmed','offered'))
                   INDEX(activity_id, status, queued_at); INDEX(user_id, status)
rsvp_status_history id, rsvp_id, from_status, to_status, reason, actor_id NULL,
                   source NULL CHECK (for_you|explore|search|share_link|other),
                   impression_id NULL → recommendation_impressions ON DELETE SET NULL,
                   created_at
                   -- source and impression_id: set only on a join's row, only with active
                   -- research consent (O1); impression_id only when it was served to that user
                   -- for that activity. Withdrawal clears both (T-W3.02, ADR 0014).
attendance_events  id, rsvp_id, event_type (checkin_qr|checkin_gps|verified_present|
                   verified_absent|correction), distance_m NULL, accuracy_m NULL,
                   actor_id NULL, correction_reason NULL, recorded_at
attendance_labels  id, rsvp_id, label (attended|no_show|unknown|excused|not_applicable),
                   label_version, source (checkin|organiser|timeout|system),  -- organiser means the host
                   verified_by NULL, verified_at NULL, supersedes_id NULL, created_at
                   UNIQUE(rsvp_id, label_version)
```

`attendance_labels` is authoritative; `rsvps.attendance_status` is a cache.

### 6.4 Communication (chat P1 for the app, P0 for the web; others P0)

```
chat_messages      id, activity_id, user_id NULL (NULL for system messages),
                   kind (text|system|poll) DEFAULT 'text', client_message_id uuid NULL,
                   body (<= 1000 chars, plain text; for a poll the question, <= 200), system_code NULL
                   (cancelled|time_changed|venue_changed|gear_renamed|level_changed|teams_confirmed;
                   no joined or left), system_params jsonb NULL (cancelled: none, the reason lives
                   on the activity; time_changed: starts_at, ends_at; gear_renamed: from, to;
                   level_changed: level, the activity's new level: unread, no push, no email;
                   teams_confirmed: none, also unread, no push, no email),
                   created_at (when it is written to the chat, read after the chat lock, also for
                   a notice the worker posts late: ADR 0020 amendment 2026-12-23),
                   deleted_at NULL     -- responses add sender_name and sender_is_organiser, read from
                   users and activities with the page (text messages only), never stored
                   UNIQUE(user_id, client_message_id); INDEX(activity_id, created_at, id)
chat_user_state    activity_id, user_id, last_read_message_id NULL, muted_until NULL, archived_at NULL
                   PK(activity_id, user_id)    -- created lazily; carries no access rights
chat_polls         message_id PK (chat_messages, kind poll), activity_id, closes_at NULL,
                   revision int DEFAULT 0   -- +1 whenever the counts change
                   -- closes_at <= the time the chat turns read-only; single choice (ADR 0011)
chat_poll_options  id, message_id, position, label (<= 80 chars, plain text)
                   UNIQUE(message_id, position)    -- 2 to 6 options
chat_poll_votes    message_id, user_id, option_id, voted_at, updated_at
                   PK(message_id, user_id)          -- one vote per person (INV-27)
                   FK(message_id, option_id) -> chat_poll_options(message_id, id)
rsvp_reminders     rsvp_id, offset_minutes (30|60|180)   PK(rsvp_id, offset_minutes)
scheduled_tasks    id, kind (t24_standard|t2_standard|t24_risk_assessment|t2_targeted|
                   user_reminder|offer_expiry|label_finalise|receipt_check|
                   verify_reminder|verify_last_call),
                   activity_id, rsvp_id NULL, due_at,
                   rsvp_version NULL,      -- RSVP version when scheduled; NOT NULL for reminders
                   status (pending|processing|succeeded|retry_pending|failed|cancelled),
                   idempotency_key UNIQUE, attempts, next_attempt_at NULL,
                   locked_until NULL, last_error NULL, processed_at NULL
                   partial INDEX(coalesce(next_attempt_at, due_at))
                     WHERE status IN ('pending','retry_pending')
notifications      id, user_id, activity_id, rsvp_id NULL, rsvp_version NULL,
                   schedule_version NULL, device_id NULL, device_generation NULL, kind,
                   channel (push|email|in_app), idempotency_key UNIQUE,
                   status (queued|submitted|provider_accepted|failed|cancelled|delivered),
                   attempts, provider_ticket_id NULL, receipt_status NULL, last_error NULL,
                   created_at, submitted_at NULL, receipt_at NULL, opened_at NULL,
                   research_snapshot_at NULL
                   -- device_id is required for push only; in_app rows are `delivered` on insert
                   -- for channel in_app, opened_at is the read time
                   -- a stopped or stale email is `cancelled`, last_error = email_opt_out | stale
                   --   | email_unverified | no_recipient
                   -- 90 days after the activity finished a row is deleted, or kept with
                   --   research_snapshot_at set when its user has research consent (ADR 0022)
```

Chat access (INV-19) is derived from the host or an RSVP that is confirmed or offered with
`offer_expires_at > now()`. New members can read earlier retained messages. The first eligibility
timestamp is the initial unread boundary and the read marker survives rejoining. Leaving,
host removal or offer expiry revokes access immediately. Cancellation posts a single system
message in the same transaction, with the activity cancellation reason when present. The host
and participants whose valid seats or offers were withdrawn by that cancellation can still
read. Drafts have no active chat. A cancelled chat is immediately read-only. Other chats become
read-only seven days after their scheduled end. At 30 days from actual cancellation or
scheduled end, respectively, chat and its reader state expire (section 15.4 and ADR 0020).
Polls: any member creates one (`POST /activities/{id}/polls`, idempotent by `client_message_id`,
counted in the chat rate limit, at most 5 open per activity); a vote is created, changed or
withdrawn until `closes_at` or the chat turning read-only; results are per-option counts and the
viewer's own vote, never voter identities. A vote counts only while its voter is the host or holds
a live seat that began no later than the vote. A poll that has not ended applies this when it is
read, so an expired offer stops counting before the worker has run; the worker then deletes the
votes of a member whose seat ended (leave, host removal, offer expiry), raises the revision and
announces the new counts. A poll that has ended (deadline, cancellation or read-only chat) keeps
its result (ADR 0011 addendum).

### 6.5 Recommendation (P0)

```
recommendation_requests    id, request_id, user_id, ranker_version, config_hash, feature_schema,
                           params_hash NULL (legacy snapshots), experiment_assignment_id NULL, candidate_count (all eligible),
                           context jsonb (pins and their source, home area, interests; from
                           rq1-candidate-v3: interests and browse region, ADR 0027, built in #97;
                           rq1-candidate-v4 and rq1-candidate-v5 add the ranker's `signals` in #103),
                           generated_at
recommendation_candidates  recommendation_request_id, activity_id, rank, score,
                           features jsonb (values read at generated_at, INV-10)
                           PK(recommendation_request_id, activity_id),
                           UNIQUE(recommendation_request_id, rank)   -- at most 200 per request
recommendation_impressions id, recommendation_request_id, activity_id, position,
                           relevance_score, final_score, interleave_team NULL,
                           served_at, viewed_at NULL, clicked_at NULL
                           UNIQUE(recommendation_request_id, activity_id),
                           UNIQUE(recommendation_request_id, position)
```

Candidates are every eligible activity up to 200 in the serving ranker's order; `candidate_count`
keeps the total when more are eligible. All three tables are research data (§15.4, ADR 0014).
Requests, including empty ones, are stored only while research consent is active (the research
consent flow T-W8.08, online `experiment_assignment_id` wiring, and research exports will not be
built, D-45; existing backend snapshot/withdrawal code remains untouched for now). A request can
be reused for ten minutes when its inputs match and its served activities are still eligible
(ADR 0015). Making a published activity public changes the reuse inputs for matching
category and area filters. Joins are attributed offline (§11.2).

### 6.6 Prediction and intervention (online scheduled predictions/interventions will not be built, D-45)

Production computes the host shortfall warning on request without storing predictions or
interventions (ADR 0029, built in #108). The tables below will not be built (D-45).

```
model_versions     id, name, algorithm, version, artifact_path, artifact_sha256,
                   feature_schema_version, training_dataset_version, training_code_commit,
                   metrics jsonb, trained_at, deployment_status (candidate|active|retired)
                   partial UNIQUE(name) WHERE deployment_status = 'active'
predictions        id, rsvp_id, model_version_id NULL (NULL = rule/Bayesian baseline),
                   config_version, purpose (scheduled|t24_decision|t2_decision),
                   feature_cutoff_at, features_snapshot jsonb, p_attend CHECK 0..1,
                   computed_at
                   INDEX(rsvp_id, purpose, computed_at)
risk_interventions id, activity_id, experiment_assignment_id, config_version, assessed_at,
                   expected_attendance, shortfall_probability, minimum_required,
                   action (none|reconfirmation_requested|host_alerted|
                   standby_notice|targeted_reminder), decision_reason
risk_intervention_predictions  risk_intervention_id, prediction_id   PK(both)
```

### 6.7 Grouping (T-W8.04, ADR 0030; migration 0044 is **Approved, not built**)

```
activities.teams_enabled   boolean, default false                                  (migration 0043)
team_formations    activity_id PK, team_count, version, confirmed_at               (migration 0043)
                   places smallint[] NULL, rated_at NULL                           (migration 0044)
team_members       activity_id, user_id, team_no   PK(activity_id, user_id)        (migration 0043)
skill_ratings      user_id, category_id, level, mu, sigma, updated_at
                   PK(user_id, category_id, level)                                 (migration 0044)
```

Only confirmed teams are stored, at most one set for each activity; a suggestion is not. The API shows
the people in `team_members` who still have the confirmed seat they had then: whoever leaves and comes
back has no team until the host confirms again. Past teammates are read by the same rule from the teams
of completed activities in the same category. A `skill_ratings` row exists only after a first result, and
no API returns it (INV-31).

### 6.8 Experiments (Will not be built, D-45)

Online experiment tables, randomisation, config freezing and assignment tracking will not be built
(D-45, owner 2026-12-26). Completed offline research is unaffected.

```
experiments            id, code UNIQUE, rq (rq1|rq2|rq3), protocol_version,
                       randomisation_unit, status (draft|running|ended), started_at, ended_at
experiment_configs     id, experiment_id, version, parameters jsonb, config_hash, frozen_at NULL
                       UNIQUE(experiment_id, version)
                       trigger: reject UPDATE/DELETE when frozen_at IS NOT NULL
experiment_assignments id, experiment_id, config_id, unit_type, unit_id, arm,
                       stratum, block_id, assigned_at
                       UNIQUE(experiment_id, unit_type, unit_id)
```

### 6.9 Infrastructure

There is no reporting or blocking of users (ADR 0026).


```
outbox_events      id, event_type, event_version, aggregate_type, aggregate_id,
                   payload jsonb, correlation_id, idempotency_key UNIQUE,
                   status (pending|processing|published|retry_pending|failed),
                   attempts, available_at, locked_until NULL, published_at NULL,
                   last_error NULL, created_at                                  (P0)
                   partial INDEX(available_at) WHERE status IN ('pending','retry_pending')
audit_logs         id, actor_id, action, entity_type, entity_id, request_id,
                   metadata jsonb, created_at       -- also every server CLI run      (P1)
share_clicks       link_type (activity|profile), target_id, ref_user_id (nil UUID when none; the
                   -- clicks of a deleted account's links move there, ADR 0028),
                   day date (UTC), count int   PK(link_type, target_id, ref_user_id, day)    (P1)
```

### 6.10 Analytics projections

Materialized views refreshed hourly by a worker: `mv_noshow_by_arm`,
`mv_calibration_bins`, `mv_recommendation_metrics`, `mv_grouping_metrics`.
The server CLI's audit and export read only these views (there is no research dashboard).

### 6.11 Gear checklist (P1, ADR 0011)

```
gear_items         id, activity_id, kind (personal|shared), label (1 to 60 chars, plain text),
                   label_key, label_version, position, created_by, created_at, updated_at
                   UNIQUE(activity_id, label_key)  -- case-insensitive name
                   -- at most 30 items and 20 shared items; kind fixed after creation
gear_checks        item_id, user_id, checked_at   PK(item_id, user_id)   -- personal items only
gear_claims        item_id PK, user_id, claimed_at, seen_label_version  -- shared only (INV-28)
```

Members only (INV-19). Definitions freeze at kickoff. Members can tick personal items and
claim or release shared items from publication until the activity ends or is cancelled.
A rename preserves the claim and marks the new version unread for its claimant. Reading
the badge acknowledges that version. Revoked membership releases access and the logical
claim immediately. An idempotent RSVP outbox consumer clears stale ticks and claims
while preserving a later booking's state. The daily job deletes gear 30 days after end
or cancellation (§15.4; ADR 0019).

### 6.12 Attendance badges: removed

Removed by ADR 0026 (PR 4). Migration 0032 created `badge_attendance` and `user_badges`; migration
0035 drops them and `notifications.badge_id`, and deletes the badge notices and the
`attendance.verified` and `badge.awarded` outbox rows. Its downgrade restores the structure only;
the data comes back only from a backup. Host verification of attendance and the verification
reminders (§7.3) stay.

---

## 7. State machines

### 7.1 Activity

```
draft -> published -> completed      (after end + label finalisation)
draft | published -> cancelled       (all RSVPs -> withdrawn, labels -> not_applicable,
                                      pending scheduled_tasks -> cancelled)
```

"Full" is computed, never stored as a status.

Any verified user may create. Web create = existing
`POST /activities` (draft) then `POST /activities/{id}/publish` as one UI action. The host RSVP
(`host_plays`) happens in the publish transaction (online experiment assignment will not be built, D-45).

### 7.2 RSVP and waitlist

Capacity rule: `count(confirmed) + count(offered) <= max_players` (INV-01).

```
join:     seat free           -> confirmed
          full, waitlist free -> waitlisted        (else ACTIVITY_FULL / WAITLIST_FULL)
seat released (cancel or expire of confirmed/offered):
          oldest waitlisted   -> offered, offer_expires_at = min(now + 2h, start - 15 min)
offered:  accept before expiry -> confirmed
          expiry              -> expired, next waitlisted -> offered
confirmed | offered | waitlisted -> cancelled  (by user)
any non-terminal -> withdrawn                  (activity cancelled)
```

Lock protocol for every transition (join, cancel, offer, accept, expire, capacity change):

```
BEGIN
  1. SELECT activity FOR UPDATE
  2. validate activity status and version
  3. validate user eligibility (verified email; on join a level is required when the category
     asks and refused when it does not, but it is never compared with the activity level)
  4. compute occupied seats
  5. validate transition via state_machine.py
  6. update rsvp (+ version)
  7. insert rsvp_status_history
  8. insert scheduled_tasks / outbox_events
COMMIT
```

- EXCLUDE violations map to HTTP 409 `RSVP_TIME_CONFLICT`, never 500.
- Activity time change: update activity and every RSVP `time_range` in the same transaction;
  RSVPs that now conflict are withdrawn with reason `time_changed` and the user is notified.
- Capacity decrease below current confirmed count is rejected (`CAPACITY_BELOW_CONFIRMED`).
- Re-joining after cancellation reuses the row, resets `queued_at`, keeps no priority.
- Phase 4 refinements (active offers on capacity and time change) in `docs/plans/phase-4-rsvp.md`
  and `docs/plans/t-4.02.md` are part of this design.
- Host RSVP: publish with `host_plays = true` inserts a confirmed RSVP with `is_organiser = true`
  (takes a seat; cancelling it returns `HOST_CANNOT_LEAVE`). Omitted or `false`: no RSVP, no
  seat, chat access as host; the web sends the choice explicitly, ticked by default.
  A booking is a host seat exactly when the booker is the activity's current host, however it
  was made (the publish choice or an ordinary join); a change of host recomputes it.
- Before the start, the host can withdraw a participant with cancellation_reason
  removed_by_host. Promotion runs and rejoin returns RSVP_BLOCKED_BY_ORGANISER. A host
  removal is not a participant cancellation and must not be used as an RQ2 training
  feature or label.
- Visibility may only widen after publication (invite_only, then unlisted, then public).
  Invite-only joins need a valid token. Charge a use once per invite and account with the
  RSVP transaction. Preview costs no uses. Unlisted is joinable by direct link and omitted
  from discovery. UUID and slug apply the same read rules, and a hidden activity returns 404.
  A waitlisted member sees limited detail. When an offer expires it stops granting current
  access before the worker updates the RSVP. Historical RSVP access applies to cancelled
  and completed activities. Only a viewer who already has access gets specific invite errors.
- Invitation links use `/share/activity/{slug}#invite=<token>`. Direct `/a/{slug}` fragments
  remain supported. A fragment stays in the browser and is
  not sent in HTTP requests, referrers or reverse-proxy logs. The browser removes it
  from the address bar and sends its secret only in authenticated request bodies. Pending
  invites stay in the same tab's session storage for at most one hour. Preview binds the
  token to the signed-in account. Successful RSVP, sign-out or an account change clears it.
- Joins from a share link send `source=share_link`. With research consent, a join stores an
  impression ID only when the source is `for_you` and the impression belongs to the same account
  and activity. Other supported sources have a null impression. Without consent both fields stay null (ADR 0018).
- Leave chat in the UI = RSVP cancel; access ends by INV-19.
- Time or venue change bumps `schedule_version`, reschedules pending tasks, posts a system chat
  message and notifies participants (in-app and email).

### 7.3 Attendance label  `PENDING D-02`

```
pending -> attended | no_show | unknown | excused | not_applicable   (versioned)
```

`pending` is the initial `rsvps.attendance_status` cache with no label row (Phase 4 decision).

| Evidence | Label | Source |
|---|---|---|
| Valid QR or GPS check-in | attended | checkin (will not be built, D-45; host manual verification only) |
| Host verification within 24 h after end | attended / no_show | organiser (means the host) |
| No check-in and no verification after 24 h | unknown | timeout |
| Pre-defined exemption (e.g. host excused) | excused | organiser (means the host) |
| Activity cancelled | not_applicable | system |

Host verification screen: checked-in participants are locked as present; every
participant without check-in must be resolved explicitly (present or absent). A bulk
"mark remaining present" action is allowed and recorded in `attendance_events`.
Corrections create a new label version with `supersedes_id`; nothing is overwritten.

Under D-09, the owner's profile shows verified attendances divided by verified
attendances plus verified absences. With fewer than three eligible outcomes it
shows “Insufficient records.” Count verified participant outcomes for activities
that finished. Exclude cancelled activities, waitlist entries, unaccepted offers,
pre-start RSVP cancellations, unverified or unresolved records, and host seats.
Other viewers receive no rate or underlying counts. Internal Bayesian reliability
remains a separate measure (§12.3).

The profile's heatmap (the last 20 weeks, ending today in Malaysia) and category radar (all
time) count only attendance the host confirmed: the current label is `attended` with source
`organiser`. A check-in alone does not count (PR 5, ui-spec ActivityStats).

Verified attendance: host verification and its corrections change the attendance labels and emit
no event. The `attendance.verified` event (ADR 0011) had only the badges as consumer and was
removed with them (ADR 0026, PR 4).

Verification reminders (built: #107 backend, #117 web text; Android text still open): at the
activity's end the host gets an in-app notification to verify before the 24 h deadline
(`verify_reminder`), and one more 4 h before the deadline if anyone is still pending
(`verify_last_call`). Same in both arms (§12.7); rescheduled with `schedule_version` and
cancelled with the activity, like `label_finalise`.

### 7.4 Teams (T-W8.04, ADR 0030; results and ratings are **Approved, not built**)

```
no teams -> confirmed          (the host sends every confirmed person exactly once)
confirmed -> confirmed         (again, until the activity ends or a result is entered)
confirmed -> with a result     (from the start until 24 h after the end; may change or be cleared)
with a result -> rated         (once, after attendance is finalised, §7.3)
```

Turning teams off hides confirmed teams, and turning them on again shows them again. After the start
the switch is fixed. An edit that makes teams impossible (fewer than 4 players, or a draft moved to a
category without levels) turns them off, unless the same request asks for them: that is refused.

### 7.5 Task processing (scheduled_tasks, outbox_events)

```
pending -> processing -> succeeded | retry_pending | failed
processing with expired lease (locked_until < now) -> retry_pending
retry_pending -> processing   (next_attempt_at reached, exponential backoff, max attempts)
```

Claiming: short transaction with `FOR UPDATE SKIP LOCKED`, set `locked_until`, commit,
then do the work. Locks are for safe claiming only; they do not promise exactly-once.

---

## 8. Invariants

Each invariant has a test named `test_invXX_*`.

| ID | Invariant |
|---|---|
| INV-01 | For every activity, confirmed + offered <= max_players at all times |
| INV-02 | At most one RSVP per (activity, user) |
| INV-03 | A user never holds overlapping confirmed/offered RSVPs (database EXCLUDE) |
| INV-04 | RSVP status changes only through the state machine and always write history |
| INV-05 | An offer cannot be accepted after `offer_expires_at` (`OFFER_EXPIRED`) |
| INV-06 | No external network call happens inside a database transaction |
| INV-07 | After-commit side effects are recorded in `outbox_events`; time-based jobs in `scheduled_tasks` |
| INV-08 | Every retryable task has an idempotency key; DB-side effects are protected by unique constraints |
| INV-09 | The result of an activity changes each person's rating at most once (retired by ADR 0026, back with ADR 0030; **Approved, not built**) |
| INV-10 | A prediction uses only data with timestamp <= `feature_cutoff_at` |
| INV-11 | `attendance_labels` is authoritative; `unknown` is never a negative training example |
| INV-12 | A frozen experiment config is immutable; each unit has exactly one stable assignment per experiment (online experiment module will not be built, D-45; completed offline research configs remain immutable per AGENTS.md) |
| INV-13 | No UI or API shows an individual's attendance probability or risk. The host sees only an activity-level shortfall warning, in words and never as a percentage, and not when so few people have joined that it would point to one person (at least five participants besides the host, ADR 0029; built in #108, #117 and #124; online pilot control/treatment arms will not be built, D-45) |
| INV-14 | Every grouping output assigns each participant exactly once and matches the team size vector. Teams the host confirms have each confirmed person exactly once and no empty team; their sizes may differ (ADR 0030) |
| INV-15 | All timestamps are UTC `timestamptz`; ranges are half-open `[start, end)` |
| INV-16 | Logs, Sentry and exports never contain tokens, passwords or precise coordinates |
| INV-17 | Losing Redis loses no business data |
| INV-18 | Money is stored as integer minor units |
| INV-19 | Chat reads and writes derive access from the host, confirmed RSVPs or strictly unexpired offers on every request. Former members can read a cancelled chat only if that cancellation withdrew their valid seat or offer. There is no separate membership table. Revocation ends live subscriptions. Polls and gear apply the active membership rule |
| INV-20 | Nearby searches use the venue area centroid for radius membership for every viewer, including the host. Android results near the radius boundary may change. Venue IDs remain visible in activity responses. Activity list and detail return a null venue address and the venue area's centroid (numeric latitude and longitude) to non-members, including waitlisted users. Hosts and confirmed or offered participants receive the venue address and coordinates. Activity share previews and Open Graph use a dedicated allowlist for every viewer and omit addresses, venue and area coordinates, payment notes, participant identities, chat and cancellation reasons (D-08). Profile previews respect profile visibility. Invite tokens are stored only as SHA-256 hashes |
| INV-21 | Public URLs use `public_slug` or `username`, never internal ids |
| INV-22 | Chat bodies, poll questions and poll options are plain text on every client; no HTML or markdown rendering. A poll is a message of kind `poll`; its options and counts render from structured fields, never parsed from text |
| INV-23 | Every uploaded image is decoded and re-encoded server-side (WebP), EXIF removed, size and dimensions capped; original bytes are never served |
| INV-24 | Activity-critical notifications (offers, cancellation, removal by the host, time or venue change, reconfirmation requests, standard T-24h and T-2h reminders) are never suppressed by mute or notification settings; email opt-out covers non-critical email only; every attempt is logged so delivery rates can be reported |
| INV-25 | Muting a chat suppresses only chat-message notifications |
| INV-26 | A host seat counts toward capacity. Hosts cannot verify their own attendance. Exclude host seats from RQ2 training and evaluation (badge sentences removed by ADR 0026) |
| INV-27 | One vote per (poll, user), changeable only before `closes_at` and while the chat is writable. A vote counts only while its voter is the host or holds a live seat that began no later than the vote; a poll that has ended keeps its result |
| INV-28 | A shared gear item has at most one claimant |
| INV-29 | An RSVP level is seen only by its participant and the activity's host. No other member, waitlisted or removed participant, non-member or logged-out viewer gets it from any endpoint, realtime event, notification or share preview (ADR 0026 decision 4, PR 6) |
| INV-30 | After an account is deleted or deactivated, every entry point refuses it at once: refresh tokens, access tokens already issued (on their next use, not at expiry), WebSocket tickets and open sockets, chat REST, the host's actions and push (ADR 0028) |
| INV-31 | A person's rating never leaves the server: no API answer, realtime event, notification, log line or export has a rating, a team strength or a balance number, not for the host and not for the person (ADR 0030, **Approved, not built**) |

---

## 9. API contract

### 9.1 Conventions

- Prefix `/api/v1/`. JSON only. OpenAPI snapshot committed at `docs/api/openapi.json`.
- Auth: mobile `Authorization: Bearer`; web httpOnly cookies (access and refresh) + CSRF token
  header + Origin check (§15.1). The same endpoints serve both clients.
- `{id}` for activities accepts the UUID or the `public_slug`; web URLs always use the slug (INV-21).
- Share HTML and its public API need no authentication. Deployment rate limits them per IP (T-W8.06).
- Uploads are `multipart/form-data` to `/users/me/avatar`, `/users/me/banner`, and
  `/activities/{id}/cover` (ADR 0031, **Approved, not built**, up to 5 MiB) only (INV-23).
- Lists: keyset pagination `?cursor=<opaque>&limit=20` (max 100), response has `next_cursor`.
- Clients send `Idempotency-Key` on RSVP creation and accept; chat uses `client_message_id`.
- Long jobs (if added later; research exports will not be built, D-45) return `202 Accepted` with a task id; poll or wait for WebSocket.
- Optimistic concurrency on activity edits: request carries `version`; mismatch returns `STALE_ACTIVITY_VERSION`.

### 9.2 Error envelope

```json
{ "error": { "code": "RSVP_TIME_CONFLICT", "message": "...", "request_id": "req_...", "details": {} } }
```

Codes: `AUTH_REQUIRED`, `PERMISSION_DENIED`, `VALIDATION_FAILED`, `RATE_LIMITED`,
`ACTIVITY_NOT_FOUND`, `ACTIVITY_CANCELLED`, `ACTIVITY_FULL`, `WAITLIST_FULL`,
`RSVP_TIME_CONFLICT`, `RSVP_INVALID_TRANSITION`, `OFFER_EXPIRED`, `CAPACITY_BELOW_CONFIRMED`,
`STALE_ACTIVITY_VERSION`,
`EMAIL_NOT_VERIFIED`, `USERNAME_TAKEN`, `USERNAME_CHANGE_TOO_SOON`,
`HOST_CANNOT_LEAVE`, `RSVP_BLOCKED_BY_ORGANISER`, `INVITE_INVALID`, `INVITE_EXPIRED`,
(`CHECKIN_OUTSIDE_WINDOW`, `CHECKIN_TOKEN_INVALID`, `ALREADY_CHECKED_IN`, `MFA_REQUIRED`,
`MFA_INVALID`, `EXPERIMENT_CONFIG_FROZEN` will not be built, D-45)
`CHAT_NOT_ALLOWED`, `CHAT_READ_ONLY`, `MEDIA_INVALID`, `MEDIA_TOO_LARGE`, `POLL_CLOSED`,
`POLL_LIMIT_REACHED`, `GEAR_ALREADY_CLAIMED`, `LEVEL_REQUIRED`, `LEVEL_NOT_ASKED`,
`TEAMS_LOCKED`, `TEAMS_OUT_OF_DATE`, `TEAMS_TOO_FEW_PEOPLE` (all 409, §9.3),
`IDEMPOTENCY_CONFLICT` (a join key reused with another level), `WRONG_PASSWORD` (the current
password does not match), `HOSTING_NOT_ENDED` (409 on `DELETE /users/me`; the body also has
`activities`, the ones to cancel or wait for).

### 9.3 Endpoints

```
POST   /auth/register | /auth/login | /auth/refresh | /auth/logout
POST   /auth/verify-email | /auth/resend-verification
POST   /auth/forgot-password | /auth/reset-password
POST   /auth/change-password            (/auth/change-email will not be built, D-45)
-- /auth/mfa/* and /auth/sessions*: will not be built (D-45)
GET    /users/me                        PATCH /users/me          PUT /users/me/username (#105)
PUT    /users/me/interests              PUT   /users/me/category-prefs
GET    /users/me/settings               PATCH /users/me/settings
POST   /users/me/avatar | /users/me/banner      DELETE /users/me/avatar | /users/me/banner
POST   /users/me/deactivate             DELETE /users/me     (body: the password; 204, no grace
                                        period, ADR 0028)
GET    /users/{username}                (profile; fields depend on profile_visibility; resolves former usernames for 90 days, #105)
GET    /users/{username}/history        GET /users/{username}/stats
POST   /consents                        DELETE /consents/{id}  (existing backend endpoints; research consent UI/flow T-W8.08 will not be built, D-45)
POST   /devices                         DELETE /devices/{id}                (Android)
GET    /regions                         GET /categories          GET /venues?area_id=
POST   /venues
GET    /activities                      POST  /activities
GET    /activities/{id}                 PATCH /activities/{id}
POST   /activities/{id}/publish         POST  /activities/{id}/cancel
POST   /activities/{id}/cover           DELETE /activities/{id}/cover (host; ADR 0031, **Approved, not built**)
GET    /activities/{id}/invites                           (host-only metadata)
POST   /activities/{id}/invites                           (host, returns the secret once)
DELETE /activities/{id}/invites/{invite_id}               (host)
POST   /activities/{reference}/invites/redeem            (signed-in, UUID or slug, preview)
GET    /recommendations                 POST  /recommendations/events
POST   /activities/{id}/rsvps           GET   /activities/{id}/rsvps        (host)
POST   /activities/{id}/rsvps/{rsvp_id}/remove (host removes a participant)
GET    /users/me/rsvps
PUT    /rsvps/{id}/reminders            (extra reminder offsets for one RSVP)
PUT    /rsvps/{id}/level                (the participant changes their own level until the start)
POST   /rsvps/{id}/accept | /rsvps/{id}/cancel  (/rsvps/{id}/reconfirm will not be built, D-45)
GET    /users/me/calendar.ics           (tokenised feed, P1)    GET /activities/{id}/ics
-- GET /activities/{id}/checkin-token and POST /activities/{id}/checkins: will not be built (D-45)
GET    /activities/{id}/attendance      PUT   /activities/{id}/attendance    (host verification)
GET    /chats                           (my chats with unread count, last message, mute state)
GET    /activities/{id}/messages        POST  /activities/{id}/messages
POST   /activities/{id}/chat/read       PUT   /activities/{id}/chat/mute
POST   /activities/{id}/polls           PUT | DELETE /activities/{id}/polls/{message_id}/vote   (members)
GET    /activities/{id}/gear            POST  /activities/{id}/gear        (members; POST host)
PATCH  /activities/{id}/gear/{item_id}  DELETE /activities/{id}/gear/{item_id}   (host)
PUT    /activities/{id}/gear/{item_id}/check | /claim   DELETE .../check | .../claim (members)
PATCH  /activities/{id}/gear/{item_id}/claim           (claimant acknowledges the displayed label version)
GET    /notifications                   POST  /notifications/{id}/opened   POST /notifications/read-all
POST   /ws-tickets                      (short-lived WebSocket ticket)
GET    /share/activity/{slug}           (public HTML with Open Graph and browser handoff)
GET    /api/v1/share/activity/{slug}    (public activity preview)
POST   /api/v1/share/activity/{slug}/click  (public daily aggregate)
GET    /share/profile/{username}        (public, W6)
POST   /activities/{id}/teams/suggestion                  (host; not stored)
GET    /activities/{id}/teams           (members and host; the host also gets who has no team yet)
PUT    /activities/{id}/teams           (host; confirms the whole assignment)
PUT    /activities/{id}/teams/result    (host; T-W8.04, not built)
GET    /activities/{id}/risk            (host; activity-level shortfall warning only, INV-13; T-W8.02)
GET    /health/live                     GET   /health/ready
```

All web-track endpoints are additive, except the one-time exception of ADR 0026 for PR 3 to PR 6
(roles, badges, categories, levels; the list is in the ADR). From T-W8.04 on, changes are additive
again. Operational server CLI commands (T-W8.05) have no HTTP endpoints; online experiment
freezing and research exports will not be built (D-45).

- **Join body (T-W3.02):** `POST /activities/{id}/rsvps` takes `{version, source?, impression_id?}`.
  Both new fields are optional; an old `{version}` body behaves as before. From PR 6 it also takes
  `level` (beginner | intermediate | advanced): required where the category asks
  (`LEVEL_REQUIRED`, 422), refused where it does not or for the host (`LEVEL_NOT_ASKED`, 422); the
  same idempotency key with another level is `IDEMPOTENCY_CONFLICT` (409), compared before the
  version, and the web then reads the saved place instead of joining again. A level never blocks
  joining, the waitlist, promotion or accepting an offer; accepting asks nothing and keeps the
  waitlist level. `PUT /rsvps/{id}/level` `{level}` changes it while the RSVP is active and before
  the start, without notifying the host and without bumping the activity version.
- **`ActivityView.viewer` (T-W3.02):** every activity response for a signed-in viewer carries
  `{role, actions, join_blocked, rsvp}`, null without a session.
  - `role`: host | member | offered | waitlisted | visitor.
  - `actions`: join | join_waitlist | accept_offer | decline_offer | leave | manage (open-ended,
    additive).
  - `join_blocked`: why a visitor cannot join (email_not_verified | full | started | cancelled),
    or null. A level mismatch never blocks joining (ADR 0026). A time clash is not predicted; the
    join answer reports it.
  - `last_level` (PR 6): the viewer's last level given in this category, to pre-fill the choice,
    or null.
  - `rsvp`: the viewer's active RSVP (id, status, version, queued_at, offer_expires_at, `level`
    (PR 6, the viewer's own), and
    `position` for a waitlisted RSVP: 1 + the waitlisted RSVPs ahead in offer order
    `(queued_at, id)`, computed when read and never stored).
  - Clients show actions from this field and hold no permission logic of their own.
- **`ActivityView.asks_level` (PR 6):** every activity response carries its category's
  `asks_level`, so the detail and the invite preview say whether joining, the waitlist and a level
  change ask the participant's level without a categories request.
- **Teams (T-W8.04):** `ActivityView.teams_enabled` is the host's switch, optional on create and edit.
  `GET /activities/{id}/teams` returns `{version, confirmed_at, teams, without_team, roster_token,
  can_edit}`. `teams` is null until the host has confirmed, while teams are off and after a cancellation, with `version` 0;
  that is an answer, not an error. `without_team` and `roster_token` are for the host only. A person is
  `{rsvp_id, display_name, is_deleted, is_organiser}`, with the `rsvp_id` of the roster and never a level
  (INV-29). `POST .../suggestion` `{team_count}` returns `{teams, roster_token}` and
  saves nothing; at most 30 in 10 minutes for each host (429 `RATE_LIMITED`, §15.2).
  `PUT .../teams` `{version, roster_token, teams: [[rsvp_id]]}` saves every confirmed person exactly
  once; sending the saved teams again changes nothing. `roster_token` stands for the confirmed seats and
  when each began, never for a level; the host sends the one from the answer their teams are based on.
  Conflicts: `TEAMS_OUT_OF_DATE` (somebody left, arrived, or left and came back, or the teams were
  confirmed elsewhere: read again), `TEAMS_TOO_FEW_PEOPLE` (at least 4 people, and 2 for each
  team), `TEAMS_LOCKED` (teams off, not published, or ended), `ACTIVITY_CANCELLED`.
- **Notifications (T-W5.02):** `GET /notifications?cursor=&limit=` (1 to 50) returns the caller's
  in-app rows, newest first, never research snapshots: `{items, next_cursor, unread_count}`. An
  item is `{id, kind, created_at, read_at, activity {id, public_slug, title, starts_at, status},
  offer}`; `offer {rsvp_id, version, expires_at}` is set only while the offer the row is about is
  still open to the caller. The client writes the text from `kind`; rows store none.
  `POST /notifications/{id}/opened` sets `read_at` once (204; 404 `NOTIFICATION_NOT_FOUND` for any
  row not in the caller's list). `POST /notifications/read-all` marks rows made up to now and
  returns `{unread_count}`. No archive (owner, 2026-12-19).

### 9.4 WebSocket

- `/ws/me` (sole WebSocket route for both Web and Android; legacy `/ws/activities/{activity_id}`
  removed per ADR 0025 / D-28): one connection per client for every activity the user can
  access. Handshake: `POST /ws-tickets` (cookie + CSRF on web, or Bearer + refresh token on
  Android; single use, 30 s, Redis) then `?ticket=`.
  Browser Origin, cookies and refresh-family status bind browser grants to that session; Android
  Bearer tickets skip Origin and bind to the refresh family.
  Access is re-checked per broadcast (INV-19). Leaving, removal and offer expiry send an
  activity ID invalidation to the affected subscriber and drop that room. A cancellation
  forwards the minimal status event and then drops the room. Retained history stays available
  through REST under ADR 0020.
- Sending chat uses REST with `client_message_id`, never the socket. Client frame: `ping`.
- Envelope:

```json
{ "event_id": "evt_...", "event_type": "activity.updated", "event_version": 1,
  "activity_id": "act_...", "occurred_at": "2026-12-02T12:00:00Z", "payload": {} }
```

- Events: `activity.access_changed`, `chat.message_created` (message ID only; a poll is announced
  the same way and read through REST),
  `chat.poll_updated` (per-option counts, voter total and revision only, ADR 0011), `rsvp.updated`,
  `activity.updated`, `activity.cancelled`, `announcement.created`, `notification.created`. The gear
  list has no event in v1: clients refetch on focus and after a conflict. Teams have none either
  (ADR 0030): confirming posts a chat notice, which arrives as `chat.message_created`.
- Delivery: persisted in PostgreSQL, broadcast via Redis pub/sub (no replay); clients refetch
  via REST after reconnect. Schemas versioned in `docs/api/websocket.md`.

---

## 10. Background processing

### 10.1 Outbox

Business transactions insert `outbox_events` in the same transaction. A Beat-triggered
dispatcher claims due events (lease standard, §7.5) and calls the consumer
(notification send, WebSocket broadcast, gear claim release on an RSVP change). If Redis is down,
events stay in PostgreSQL and are retried later (INV-17).

### 10.2 Idempotency keys

| Task | Key |
|---|---|
| Reminder (standard and user) | `rsvp_id:kind:schedule_version` (user reminders use kind `user_reminder:{offset}`) |
| Invite redemption | `invite_id:user_id` |
| Risk assessment | `activity_id:t24:config_version` |
| Attendance finalisation | `activity_id:label_finalise:v{schedule_version}` |
| Verification reminders | `activity_id:verify_reminder:v{schedule_version}`, `activity_id:verify_last_call:v{schedule_version}` |
| Applying a result to the ratings (**Approved, not built**) | `team_formations.rated_at`, set in the same transaction |
| Recommendation event | `impression_id:event_type` |
| Experiment assignment (will not be built, D-45) | `experiment_id:unit_id` |
| Outbox consumer | `consumer_name:event_id` |

External push can still duplicate on rare network failures; this is accepted and logged.

### 10.3 Queues and schedules

| Queue | Work |
|---|---|
| notifications | push and receipts (time-sensitive) |
| email | verification and reset mail on the same worker |
| compute | batch prediction, MV refresh |
| default | outbox dispatch, label finalisation, misc |

| Schedule | Frequency |
|---|---|
| Outbox dispatcher | every 1 min |
| scheduled_tasks dispatcher | every 1 min |
| Email dispatcher fallback | every 30 seconds, plus a best-effort kick after token commit |
| Push receipt check | every 15 min |
| Scheduled predictions (will not be built, D-45; ADR 0029 computes shortfall on request) | every 6 h |
| Materialized view refresh | hourly |
| Chat purge (messages older than 30 days after activity end) | daily |
| Account deletion check | every 10 min. Queues the cleanup of each deleted account that is not finished, from ten minutes after its deletion (ADR 0028 addendum) |
| Infrastructure cleanup | daily at 03:15 UTC. Addresses that waited for an activity to end after their creator's account was deleted, tokens expired at least 7 days ago, published or failed outbox events and succeeded or failed scheduled tasks older than 30 days, and RSVP idempotency receipts older than 7 days |

Celery Beat runs exactly one instance. Compute tasks have time limits so they never starve notifications.

#### Known retention limitation

Older failed outbox events and scheduled tasks have no recorded failure time. The 30-day
cleanup cutoff uses their last recorded runnable time: `available_at` for outbox events and
`next_attempt_at` (or `due_at` if absent) for scheduled tasks. New terminal failures record
the failure time in the retry scheduling field used by cleanup.

### 10.4 Redis

`maxmemory-policy noeviction`, AOF on. Cache keys always have a TTL. If cache pressure appears,
split cache into a separate Redis instance rather than changing the eviction policy.

---

## 11. RQ1 Recommendation

### 11.1 Pipeline

1. **Candidates (SQL):** published and `visibility = 'public'` (unlisted and invite-only never
   recommended), not started, in the user's place and categories (below), no time overlap with the
   user's confirmed/offered RSVPs, seat or waitlist available, not already joined.
   - Built originally (v0): the venue's area is the user's `home_area_id`, and the category is pinned.
   - ADR 0027 (built in #97): the venue's area is in the browse region, and the category
     is one of the interests. All of Malaysia sets no limit, a state includes every area under it,
     and an area includes only its own activities. No radius is used, and neither `home_point` nor
     `home_area_id` decides which activities are candidates.
2. **Relevance (built in #103, T-W8.01):** `Rel = 0.30 I + 0.20 S + 0.20 D + 0.15 T + 0.10 F + 0.05 U`
   (interest, skill fit, distance decay, time preference, social, urgency), each normalised to [0, 1].
   Skill fit loses its input with ADR 0026 (no `self_skill`). From PR 6 the stored features are
   `rq1-candidate-v2`: `level` (the activity's) and `last_level` (the user's last RSVP level in the
   category) replace `skill_min`, `skill_max` and `self_skill`; records stored under v1 keep their
   v1 features. In #103, weighted + MMR serves `weighted-mmr-serving-v1` (`rq1-candidate-v4`) and
   `weighted-mmr-browse-v1` (`rq1-candidate-v5`): level weight is 0 (replay-v2 found no gain),
   distance weight is 0 in browse mode (ADR 0027), the remaining weights are renormalised to sum
   to 1, and each candidate stores its `signals` in `features`.
   Missing signals for cold-start users: renormalise the remaining weights, never score as 0.
3. **MMR re-rank:** `MMR(a) = λ Rel(a) - (1 - λ) max_{b in S} Sim(a, b)`, λ = 0.70, greedy until K.
   `Sim(a, b) = 0.6 [same category] + 0.2 [same venue] + 0.2 [start times within 3 h]`.
4. Serve the top K (K = 10). Store request, candidate and impression data only with active
   research consent. Return null impression IDs to participants without active consent.

Weights, λ and Sim are fixed in code for production (#103, T-W8.01); online `experiment_configs`
freezing and interleaving will not be built (D-45). Completed offline RQ1 replay (§11.3) is unaffected.

### 11.2 Instrumentation

Web clients report `viewed_at` with IntersectionObserver and batch events to
`POST /recommendations/events` for cards with an impression ID. Explore and search are outside
impression tracking.

`served_at` (returned) -> `viewed_at` (card >= 50% visible for >= 1 s, reported by client)
-> `clicked_at`. A join is attributed offline by the analysis pipeline, never at runtime: an RSVP
within 24 h after the latest preceding impression of that activity for that user, using RSVP
timestamps and the RSVP `source` (T-W3.02). `recommend` does not observe RSVP writes (ADR 0014).

### 11.3 Evaluation

| Method | Role |
|---|---|
| Chronological | Baseline A |
| Popularity | Baseline B |
| Weighted ranking (no MMR) | Ablation |
| Weighted ranking + MMR | Proposed |
| Content-based | Optional baseline (P2) |

NDCG@10 is the primary offline metric (D-06). Other metrics include Precision@K,
intra-list diversity, category coverage, join-through rate,
team-draft interleaving win rate (P1). Synthetic data shows algorithm behaviour only, not user satisfaction.

---

## 12. RQ2 Prediction, risk and intervention

### 12.1 Model pipeline

```
historical data -> point-in-time features -> temporal train/calibration/validation/test split
-> LR | LightGBM | CatBoost -> calibration (Platt if small, isotonic if large)
-> record validation-selected research candidate -> frozen held-out comparison
```

Use the same chronological split for every model. Compare LR, LightGBM and CatBoost
with the historical rate, overall rate and Beta-Binomial baselines. Record the candidate
selected on validation and evaluate all methods in the frozen held-out comparison.
Production uses the Bayesian score defined in §12.3 (D-24).

### 12.2 Features (separate definitions for T-24h and T-2h)

Historical behaviour (attended, no-shows, reliability as of cutoff), booking behaviour
(lead time, past cancellation rate), activity (category, time, size, fee), geography (distance,
from home point or area centroid),
temporal (weekday, hour), notifications sent before cutoff, weather forecast available at cutoff.

Keep late participant cancellations as a separate past-behaviour feature, using
existing cancellation timestamps without new storage. The window is the two
hours before the activity starts. Use only cancellations already observable at
the feature cutoff. Exclude host removals from participant cancellation features.

Forbidden: future check-ins, actual weather, notifications opened after cutoff,
reliability recomputed after the fact, statistics computed on the full pilot dataset.

### 12.3 Bayesian reliability

Let `q_train` be the overall no-show rate among eligible verified participant outcomes in
the GatherX training period. For `0 < q_train < 1`, the no-show probability uses a
`Beta(10 × q_train, 10 × (1 − q_train))` prior. The attendance probability at cutoff is
`p_u = (attended + 10 × (1 − q_train)) / (attended + no_shows + 10)`, using only eligible
verified outcomes visible at that cutoff. Exclude `unknown` and host seats. A participant
without eligible history has `p_u = 1 − q_train`. Before the formal pilot, `q_train` uses a
rolling average over eligible verified outcomes (ADR 0029, built in #108). Freeze the population
prior for the formal pilot. Keep individual probabilities internal and never use them alone to
block users.

### 12.4 Evaluation

Brier score is the primary offline metric (D-06). Secondary analyses include
log loss, calibration curves, ROC-AUC, PR-AUC, ECE, threshold metrics and SHAP (P1).
The project lead will confirm the online pilot primary metrics separately (D-41).

### 12.5 Evidence and cold start

The evaluation has three layers (D-23).

| Layer | Purpose |
|---|---|
| Kaggle medical appointments | Compare the classifiers and three baselines using features known by the day before the appointment and a chronological split. Appointment dates have day precision. |
| GatherX synthetic data | Verify T-24h/T-2h point-in-time features and the end-to-end workflow. |
| GatherX pilot | Preliminary evaluation on recreational events under the frozen policy. |

The thesis reports domain differences in participants, booking and reminder
behaviour, and labels. Kaggle accuracy and calibration describe the appointment
dataset. GatherX performance is estimated from GatherX evidence. Medical features
stay in the external comparison; the GatherX schema uses its own feature contract.

| Stage | Policy |
|---|---|
| Development | External model comparison and synthetic workflow validation |
| Pre-pilot | Collect eligible verified GatherX outcomes and define the training period |
| Score preparation | Estimate the training-period prior for production and keep the classifiers as research comparators |
| Formal pilot | Freeze the Bayesian prior and risk policy for prospective evaluation |
| Post-pilot | independent evaluation, retraining, thesis analysis |

Set policy activation for a training period missing either verified outcome class during W8 design.
Report offline classifier results as measured; the pilot evaluates the Bayesian risk policy.

### 12.6 Risk engine

`E[X] = Σ p_i`; `Risk = P(X < m)`, m = `min_players`.
Use the posterior attendance probabilities from §12.3 for participant seats.
Poisson-binomial DP: `dp_i(k) = dp_{i-1}(k)(1 - p_i) + dp_{i-1}(k - 1) p_i`, O(N²) time, O(N) space.
Assumes conditional independence of attendance; this limitation is reported.

### 12.7 Intervention policy

W8 evaluates the individual threshold against the Bayesian attendance probability `p_u`
and the group threshold against the shortfall risk from those probabilities (D-24).

| Time | Control | Treatment |
|---|---|---|
| T-24h | standard reminder | standard reminder + risk assessment |
| High risk (Risk > 0.25) | nothing extra | reconfirmation request to participants with p < 0.70; aggregate alert to the host; optional standby notice to waitlist (not a seat offer) |
| Seat released | normal waitlist promotion | normal waitlist promotion |
| T-2h | standard reminder | standard reminder + targeted message to p < 0.70 |
| End | attendance verification; host verification reminders (in-app) | same |

```yaml
risk_policy:
  shortfall_threshold: 0.25
  individual_attendance_threshold: 0.70
  risk_assessment_hours_before: 24
  targeted_reminder_hours_before: 2
  max_extra_reminders: 2
  allow_overbooking: false
  automatic_rsvp_cancellation: false
```

Predicted absence never frees a seat. Only an actual cancellation does (ADR 0006).

Production runs the uniform host shortfall warning on request for everyone with no arms (ADR 0029,
built in #108, #117 and #124). The formal online pilot, control/treatment intervention arms,
reconfirmation prompts and targeted messages in the table above will not be built (D-45, owner
2026-12-26). Completed offline RQ2 research (§12.1–§12.6) is unaffected.

Participant-chosen reminders (`rsvp_reminders`, `user_reminder` tasks) are not part of the
experiment: they are sent identically in both arms, are excluded from `max_extra_reminders`,
and are logged separately so outcome analysis can adjust for them. The host's own RSVP
(`is_organiser`) enters the risk engine with p = 1 and is excluded from model training rows and
from targeted messages, because hosts are not prediction targets.



---

## 13. RQ3 Team formation

### 13.1 Problem

Given N participants, K teams, a skill value μ per participant, pair history and a team size
vector, minimise `F = α B_norm + β R_norm`, α + β = 1 (default α = 0.70, β = 0.30).

Online (ADR 0030, T-W8.04), μ is the person's rating for the category and the level of the booking,
or the start of that level when they have no result yet (§13.4). Results are not built, so today it is
always the start of the level. Teams exist only where the host turns
them on: the switch is shown when the category asks for a level and the activity allows at least 4
players, and the host can change it in the edit page until the start. The host generates, adjusts and
confirms; members see teams only after that.

- Team size vector: `N mod K` teams get `floor(N/K) + 1`, the rest `floor(N/K)`.
- `B_norm = (max team mean μ - min team mean μ) / (max μ - min μ over participants)`, 0 if all equal.
- `R_norm = repeated within-team pairs / total within-team pairs`.

### 13.2 Production local search and GA comparator

Use snake-start local search for production (D-22). Scan cross-team swaps in
deterministic seat-pair order, accept the first improvement, and restart from the
best partition with a seeded perturbation after a full unsuccessful scan. Use the
shared integer score. Online it runs in the request (ADR 0030). The offline v2 comparison uses 15,680
scored candidates per run. On three discrete levels (`levels-v1`, `docs/plans/t-w8.04.md`) local search
was better than snake in 228 of 360 cases, the same in 132 and never worse.
GA remains an offline comparator with both initializations.

| Component | Choice |
|---|---|
| Encoding | permutation, decoded by size vector (valid by construction) |
| Initial population | random + optional snake seed |
| Selection | tournament (size 3) |
| Crossover | order crossover, rate 0.90 |
| Mutation | cross-team swap, rate 0.15 |
| Elitism | 2 |
| Evaluation | delta evaluation after swaps |
| Termination | offline evaluation or generation cap |
| Reproducibility | seed + input snapshot + algorithm version |

```yaml
genetic_algorithm:
  population_size: 80
  tournament_size: 3
  crossover_rate: 0.90
  mutation_rate: 0.15
  elite_count: 2
  balance_weight: 0.70
  repeat_weight: 0.30
  max_generations: 200
  offline_evaluation_budget: 16000
```

### 13.3 Benchmark

Retain the v1 and v2 results as measured. Methods include random sampling and
budget-matched random search, snake draft, both GA variants, budget-matched
snake-start local search, and CP-SAT on the original exact-solver subset.
All use the same input, objective, constraints. CP-SAT uses an integer-scaled objective; the scale is recorded.
Report solver status (OPTIMAL / FEASIBLE); never call a FEASIBLE solution proven optimal.
Offline: fixed evaluation budget, seeds `[11, 23, 42, 71, 101]`, report median and spread.

The primary offline metric is absolute `ΔF = F_snake − F_algorithm` (D-06).
Percentage improvement is secondary and excludes a zero snake denominator.
Also report objective, B_norm, R_norm, runtime, gap to optimum or bound, convergence curve,
predicted win probability (two-team activities, offline only).

### 13.4 OpenSkill

Online (T-W8.04, ADR 0030, **Approved, not built**): one rating per person, category and level. It
starts at 20, 25 or 30 for Beginner, Intermediate and Advanced, with σ = 25/3. The host enters one
result per activity. After attendance is finalised it is applied once with Plackett-Luce and the
OpenSkill defaults, without the people marked no-show or excused. There is no correction afterwards
and no recomputation. Until somebody has a result, the distance between the starts does not change the
teams, because `B_norm` divides by the range.

Offline research uses this loop:

```
self-assessed skill -> initial μ (1..5 -> 15, 20, 25, 30, 35), σ = 8.33
-> team formation -> verified match result -> OpenSkill update -> history -> next formation
```

Ratings change from match results, never from team assignment. Offline, result corrections create a new
`result_version` and recompute the affected category in chronological order.
Model choice (e.g. PlackettLuce) is validated per category.

---

## 14. Experiments

> **Online experiment module will not be built (D-45, owner 2026-12-26).** The online experiment
> tables (§6.8), randomisation and arms (E-RQ1 interleaving, E-RQ2 interventions, E-RQ3 online
> arms), research consent flow (T-W8.08), and pseudonymised research exports (T-W8.05) will not be
> built. Completed offline research (`T-6.01` to `T-6.08`, `levels-v1`, and §14.5 reproducibility
> manifests for offline runs) is unaffected; the online pilot specification below is kept as
> historical context only.

### 14.1 Structure

| Experiment | Unit | Arms | Method |
|---|---|---|---|
| E-RQ1 | recommendation request | baseline vs weighted + MMR | offline replay + team-draft interleaving (P1) |
| E-RQ2 | activity | control vs treatment (§12.7) | stratified randomisation |
| E-RQ3 | activity with teams turned on (ADR 0030) | snake vs snake-start local search | stratified randomisation, independent of E-RQ2 |

E-RQ2 and E-RQ3 form a 2x2 factorial: assignments are independent, so both main effects are
estimated from the same activities. This needs teams that are formed after check-in, so that grouping
cannot affect same-activity attendance. Online a host can confirm teams before the start (ADR 0030),
so the pilot must settle this before both experiments share activities. RQ3's primary evidence is the
offline benchmark; pilot results are exploratory.

### 14.2 Assignment

Server-side, at publish time.
Only activities whose category has `is_pilot = true` are eligible; all other categories are
created and served normally but excluded from E-RQ2 and E-RQ3 and from pilot metrics.
Stratified by category, permuted blocks of size 2 or 4.
Stored in `experiment_assignments`; stable and unique per unit (INV-12).

### 14.3 Protocol requirements

The offline primary metrics are RQ1 NDCG@10, RQ2 Brier score, and RQ3 absolute
`ΔF = F_snake − F_algorithm`. RQ3 percentage improvement is secondary. The online
primary metrics remain pending the project lead's confirmation (D-06, D-41).

Pre-defined before the pilot: unit, eligibility, primary and secondary outcomes, exclusions,
missing-data rule, analysis method, stopping rule. Analysis is intention-to-treat with delivery
rates reported. Uncertainty is reported as effect sizes with 95% CIs, using cluster-aware methods
(GEE or cluster bootstrap) chosen by the actual cluster structure. A first-exposure robustness check is included.

Common conditions (both arms, from the first pilot day, ADR 0011 as amended by ADR 0026): host
verification reminders, participant-chosen reminders, gear checklist and polls. They are identical
in both arms and never read the assignment. The protocol states them as conditions of the whole pilot.

### 14.4 Sample size and framing

Rough planning: control no-show 25% to treatment 15%, α = 0.05, power 0.8, 10 participants per
activity, ICC 0.05 gives about 74 activities (37 per arm). If the pilot cannot reach this, it is
reported as a **feasibility study**: feasibility, effect sizes and uncertainty, no significance claims.
The analysis reports the observed control rate and a sample-size sensitivity check.

### 14.5 Reproducibility manifest

```yaml
experiment_manifest:
  experiment_id: rq3_grouping_v1
  protocol_version: "1.0"
  dataset_version: synthetic_v1
  code_commit: "<git-sha>"
  config_hash: "<sha256>"
  algorithm_version: ga_v1
  seeds: [11, 23, 42, 71, 101]
  environment: { python: "3.14", dependency_lock: uv.lock }
  metrics: [objective_value, runtime_ms, balance, repeat_penalty]
```

Configs, models and ranker versions are frozen during the pilot. Changes happen only at
pre-declared checkpoints and results are analysed per version.

---

## 15. Security and privacy

### 15.1 Authentication

Argon2id; access JWT 15 min; refresh token random 256-bit, 30 days, atomic rotation,
family revoked on reuse; client single-flight refresh; uniform auth errors; rate limits per IP
(Nginx) and per account (Redis fixed window); tokens never logged.

Web: tokens in httpOnly Secure SameSite=Lax cookies (refresh scoped to `/api/v1/auth`), CSRF header
(double submit) plus Origin check; JavaScript never sees a token. Mobile: bearer in secure storage.
Verified email required to create or join (`EMAIL_NOT_VERIFIED`); verify and reset tokens hashed,
single use (24 h, 1 h). Password change revokes other sessions and devices; password reset revokes
all sessions and devices.
MFA (T-W7.01), Google sign-in (T-W7.06), sessions list/revoke and email change (T-W7.02 remainder)
will not be built (D-45).
Username: `^[a-z0-9_]{3,20}$`, reserved list; change once per 30 days, the old name redirects for 90
days and is never given to anyone else (D-39; built in #105, #111, #112).

### 15.2 Authorisation

The columns are relations to one activity, not account types: there is one user type (ADR 0026).
A Member holds a confirmed seat or an unexpired offer (INV-19); the Host created the activity.

| Permission | Anonymous | Signed-in user | Member | Host |
|---|---|---|---|---|
| Open share links (limited preview, §6.2 and INV-20) | yes | yes | yes | yes |
| Discover, RSVP | | yes | yes | yes |
| Chat, start and vote in polls, read the gear list, tick or claim gear (INV-19) | | | yes | yes |
| Create an activity | | yes (verified email) | yes | yes |
| See the confirmed teams, and the result once built (ADR 0030) | | | yes | yes |
| Manage the activity, upload/delete its cover photo (ADR 0031, **Approved, not built**), edit the gear list, invites, remove participants, verify attendance, form teams | | | | yes |
| See the activity-level shortfall warning (INV-13) | | | | yes |

Every resource check is object-level (ownership or RSVP state, INV-19). Operational server CLI
commands (deactivate account, take down activity, attendance audit; T-W8.05) are run by the owner
over SSH (ADR 0026); online experiment freeze and pseudonymised research exports will not be built
(D-45).

Rate limits (Nginx plus Redis): auth endpoints per IP and per account; `/share/*` 60 requests per
minute per IP. Chat allows 10 messages per 10 seconds per user per activity and 20 per minute
per user across activities. Uploads are limited to 10 per hour per user. Activity
creation 10 per day per user until the account is 7 days old. Team suggestions 30 per 10 minutes
per host, over all their activities.

### 15.3 Check-in

QR and GPS check-in (T-W8.03, T-5.03) will not be built (D-45). Attendance is recorded solely
through host manual verification within 24 hours after the activity ends (§7.3). The login-page
QR points to the Android APK download page (`/download/`) and is unrelated to check-in.

### 15.4 Data handling

Home location rounded to ~1 km; no raw check-in coordinates; chat (with polls and votes) and the gear
list deleted 30 days after scheduled end or actual cancellation, as applicable;
uploaded images (avatars, banners, and activity covers under ADR 0031, **Approved, not built**)
re-encoded to sRGB WebP and stripped of EXIF/GPS (INV-23) and served through FastAPI at `/media/`
with authorization checks (ADR 0023, ADR 0031) and a content-security policy that blocks script
execution; activity cover photos are deleted on cancellation and host account deletion (ADR 0028,
ADR 0031); share pages expose only the fields allowed by
INV-20; share click counts are daily aggregates with no IP or user agent; deactivation hides the
profile and removes the user from discovery; deletion (ADR 0028) removes the
personal data at once with no grace period and keeps a tombstone, so kept records are pseudonymised,
not anonymised (the address of a venue that another open activity uses is cleared when that activity
is over); places in activities that have not started are given up, records of started and
ended ones stay unchanged, teams included, ratings are deleted (ADR 0030, **Approved, not built**), and
votes are deleted only from polls that have not ended (INV-27); the formal research consent flow
(T-W8.08) and pseudonymised research exports will not be built (D-45), while existing backend
consent-withdrawal cleanup (deleting recommendation requests, candidates, impressions and
notification snapshots in the same transaction, ADR 0014, ADR 0022, ADR 0028) remains untouched
for now; Sentry scrubs tokens, personal data, location;
backups encrypted with retention limit; account deletion has a defined procedure. Technical
measures do not by themselves establish PDPA or ethics compliance (D-05).

### 15.5 SQL construction

- Every value in a SQL statement is a bind parameter. Outside input is never formatted into SQL
  text, with or without an f-string.
- Identifiers that must be chosen at run time (a table, a column, a sort key, a direction) come
  only from a fixed allowlist in code, mapped from the request value; anything else is rejected.
- Prefer SQLAlchemy expressions; raw SQL uses `text()` with bound values.
- T-W7.05 reviews every SQL string built with an f-string against these rules (PLAN.md Known
  issues).

---

## 16. Deployment and operations

### 16.1 Environments

Development: Docker Compose runs postgres, redis, mailpit; FastAPI and Vite run locally (Expo
only when the Android track resumes).
Production: one VM, `compose.prod.yaml` with nginx, api, worker, beat, postgres, redis;
pinned images, volumes, healthchecks, restart policies, resource limits.

### 16.2 Routes

```
/            web app static files (SPA fallback)
/share/activity/{slug}  FastAPI Open Graph HTML; browser handoff to /a/{slug}?preview=share
/u/{name}    share renderer for profiles (W6)
/api/v1/     FastAPI
/ws/         WebSocket (/ws/me, 1 h read timeout)
/media/      FastAPI-authorized avatars, banners (ADR 0023) and activity covers (ADR 0031, **Approved, not built**; no script execution)
/download/   signed Android APK + checksum (page and QR target)
/health/live, /health/ready
/docs        development only
```

There is no admin web route and no SQLAdmin (ADR 0026). The owner runs the server CLI over SSH.

### 16.3 Release process

Validate (lint, types) -> test (unit, integration, property, concurrency) -> contract and migration checks
-> build (web, images, dependency audit) -> backup -> migrate (one-off job, never on every worker start)
-> deploy versioned containers -> smoke test -> rollback or forward-fix (destructive migrations use expand/contract).

### 16.4 Targets (pilot)

API p95 < 300 ms (non-compute), availability 99.5%, RPO 24 h (daily encrypted offsite backup),
RTO 2 h (verified by a restore drill). Monitored: error rate, latency, DB connections,
oldest pending task age, outbox pending age, worker heartbeat, notification failure rate,
last successful backup, disk usage, inference errors. Single server is an accepted single point of failure.

### 16.5 Configuration

`.env.example` lists names only: `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`,
`EXPO_ACCESS_TOKEN`, `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `SENTRY_DSN`, `DOMAIN`, `APP_ENV`,
`CSRF_SECRET`, `MEDIA_ROOT`, `PUBLIC_BASE_URL`, `CORS_ORIGINS`. (`QR_SIGNING_KEY` and
`MFA_ENCRYPTION_KEY` are unused: QR check-in and MFA will not be built, D-45.)

### 16.6 Zero-cost choices

Oracle Cloud Always Free (verify ARM64 compatibility) or student credit or local server; student domain
or DuckDNS; Let's Encrypt; Expo Push + FCM (Android only); Open-Meteo; Google Maps search links built from address text (no API
key, no map embed); SMTP through the university or a free tier for verification, reset and reminders;
self-hosted fonts and a local media volume instead of a CDN; GitHub Actions; Sentry free tier;
external free uptime monitor; local Android builds. Verify each before relying on it.

---

## 17. Testing and acceptance

| Area | Required tests |
|---|---|
| RSVP and DB | INV-01 with 100 concurrent requests; INV-02 duplicate RSVP; INV-03 overlap rejected; offer accept vs expiry race; time and capacity change |
| Workers | expired lease recovered; outbox survives Redis outage (INV-17); bounded retries |
| Security | IDOR across users; non-members cannot read chat; refresh replay revokes family; CSRF rejected without token; unverified email cannot create or join; share endpoints leak no address, payment note, member list or hidden profile fields (INV-20); uploaded non-image or oversized file rejected, EXIF removed (INV-23) |
| Chat and realtime | access follows RSVP changes (INV-19): cancelled user stops receiving events; removed user cannot read history; duplicate `client_message_id` ignored; reconnect refetch fills gaps; mute suppresses only chat notifications (INV-25); concurrent votes by one user leave one vote, no vote after `closes_at` (INV-27); poll events carry counts only |
| Engagement | gear: concurrent claims leave one claimant (INV-28), non-members get 403, leaving releases claims; verification reminders sent once per `schedule_version` and skipped when nobody is pending |
| Share links | slug and username resolve, old username redirects, revoked or expired invite rejected, `invite_only` join needs token, click counter aggregates only |
| Web | Playwright: register -> verify -> create -> share -> second user joins via link -> chat -> calendar; axe checks on main pages; keyboard-only create flow; en, zh-CN, ms render without missing keys |
| Algorithms | INV-14 property tests; Poisson-binomial equals brute force for N <= 12; features have no future data (INV-10); offline runs reproducible from seed and version (online INV-12 experiment assignment will not be built, D-45) |
| End-to-end | register -> RSVP -> host attendance verification; full -> waitlist -> cancel -> promotion; create -> group -> result |
| Deployment | migrate from empty DB; restore backup to a clean machine; production smoke test |

Designing a test is not passing it. A requirement is met only when its test is green in CI.

---

## 18. Glossary

| Term | Meaning |
|---|---|
| Offer | a reserved seat given to a waitlisted user for a limited time |
| Standby notice | message to waitlisted users that a seat may open; not a seat |
| Feature cutoff | the latest timestamp a prediction may use |
| Lease | `locked_until` on a claimed task; expiry allows another worker to retry |
| Size vector | number of players per team for a given N and K |
| ITT | intention-to-treat: analyse by assigned arm regardless of delivery |
| Host | the user who created an activity (`organiser_id`); may or may not hold a seat (`host_plays`) |
| Share link | Public URL /share/activity/{slug} or /u/{username} (W6). Activity links show a limited preview. An explicit active-account ref gets a daily count. |
| Invite token | random secret for `invite_only` activities, stored only as a SHA-256 hash |
| Area | a `regions` row of level `area` (for example Bangsar); the smallest location unit users pick |
| Pilot category | category with `is_pilot = true` (Sports and Tabletop Games, ADR 0026); retained in schema as unused flag since online experiments will not be built (D-45) |
| Level | the activity level a host picks (All levels, Beginner, Intermediate, Advanced) or the level a user gives at RSVP; it never blocks joining (ADR 0026) |
| Gear checklist | an activity's list of things to bring: personal items each member ticks, shared items one member claims |
| Poll | a chat message of kind `poll`: one question, 2 to 6 options, one changeable vote per member |
