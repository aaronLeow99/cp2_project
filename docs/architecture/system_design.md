# GatherX System Design

- Version: 4.1 (2026-12-31). It describes the system as it is built: the backend up to migration
  `0047`, the web app and the Android app. It brings versions 3.0 to 3.32 together and changes no
  decision. The version history is in §19.
- Sources: decisions are in `docs/adr/`, the web app in `docs/architecture/web_architecture.md`, the
  look in `docs/design/ui-spec.md`, the generated HTTP contract in `docs/api/openapi.json`, and the
  deployment steps in `infra/deploy/runbook.md`.
- Change policy: a design change needs an ADR first. Raise the version with every change.
- Section numbers do not change, because code, tests and ADRs refer to them. A section about
  something that was designed and then cut stays, and says so.
- Invariants (`INV-xx`) are in §8.

---

## 1. Scope

### 1.1 Product

| Client | Users | Purpose |
|---|---|---|
| Web app | Users (any user can host) | Discover, create activities, RSVP, waitlist, group chat with polls, gear checklist, calendar, notifications, profile with activity statistics, share links, settings |
| Android app (ADR 0025) | Users | The web's features on a phone, with the same API, and phone push |
| Server CLI (ADR 0026) | The owner, on the server | Deactivate or restore an account, take down an activity, look at attendance records |

There is one user type (ADR 0026). Any user with a verified email can create an activity and
becomes that activity's host (`organiser_id`). Host is a relation to one activity, never an
account role (D-12). The names `organiser_id`, `is_organiser`, `sender_is_organiser` and the label
source `organiser` are kept and mean the host. There is no admin UI and no reporting or blocking.

Categories (ADR 0026): twelve top-level categories with no subtypes: Sports, Tabletop Games, Video
Games, Outdoor & Adventure, Fitness & Wellness, Music & Performance, Arts & Crafts, Food & Drink,
Learning & Workshops, Social & Meetups, Volunteering, Culture & Trips. Each says whether it asks for
a level (`categories.asks_level`).

Languages: en, zh-CN, ms. Region: Malaysia (Kuala Lumpur, Selangor first). No map UI:
locations are a region list plus a venue address.

### 1.2 Research questions

- **RQ1** Recommendation: does weighted ranking with MMR diversification beat baselines?
- **RQ2** Attendance: does a risk-based intervention policy reduce no-shows compared with standard reminders?
- **RQ3** Team formation: how do snake-start local search and GA compare with simpler
  baselines, and how close do their solutions come to CP-SAT?

The questions are answered with offline research (§11.3, §12.4, §13.3). The online experiment that
would have compared intervention policies was cut (§14), so the RQ2 evidence is about prediction, not
about the effect of an intervention.

### 1.3 Non-goals

iOS, app store release, payment processing (price is shown, never collected), microservices,
Kubernetes, Kafka, GraphQL, vector databases, deep learning recommenders, learning-to-rank,
uplift modeling, MLOps platforms, async SQLAlchemy, map UI and geocoding or maps APIs,
web push, voice or video, images or files in chat, third-party trackers.

Designed earlier and cut for good (D-45): two-factor authentication, Google sign-in, a list of
sessions, changing the email address, QR and GPS check-in, and the online experiment module
(randomisation, arms, interventions, research consent flow, research exports). Some columns and
endpoints made for them are still in the schema; §6 marks them as unused.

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

ADRs 0001 to 0009 are recorded here and in the sections named; 0010 onwards are files in `docs/adr/`.

| ADR | Decision | Reason |
|---|---|---|
| 0001 modular monolith | One FastAPI application with modules (§3, §5) | One developer and one server. A single deployment is simpler, and import rules keep module boundaries. |
| 0002 feature-first structure | Each module owns its data, rules and service (§2.1, §5.1) | Files that change together stay together, so a feature can be understood in one place. |
| 0003 PostgreSQL source of truth | Redis never holds the only copy (§2.1, INV-17) | Constraints and locks keep seat counts correct. Losing Redis must not lose data. |
| 0004 synchronous SQLAlchemy | Sync DB access; async handlers use a thread pool (§1.3, §5.4) | Synchronous code is simpler to write, test and debug, and the expected load is small. |
| 0005 transactional outbox | Side effects recorded in the same transaction (§5.4, §10.1, INV-06, INV-07) | An event is saved in the same transaction as the change, so a crash cannot lose it. |
| 0006 capacity-safe waitlist | confirmed + offered <= max_players (§7.2, INV-01 to INV-05) | An offered seat counts towards capacity, so one seat is never given to two people. |
| 0007 independent experiments | E-RQ2 and E-RQ3 assigned independently (§14.1) | Both main effects could be estimated from the same activities. Not used: the online experiments were cut (§14). |
| 0008 model version freeze | Research configs, data and results never change once published; a new run gets a new version (§14.5) | A result can be traced to exactly what produced it. |
| 0009 single-server deployment | One VM with Docker Compose (§16.1) | The expected load is small and the budget is zero. The accepted cost is downtime if the server fails. |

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
 [Web app: React + Vite]             [Android app: Expo RN]
        |  HTTPS + WSS                        |  HTTPS + WSS
        +-------------------+-----------------+
                            v
  +----------------------------------------------------------+
  | Nginx: TLS, HSTS, CSP, limit_req, X-Request-ID, WS upgrade|
  |   /            static web app (SPA fallback)              |
  |   /share/      activity share renderer (Open Graph)        |
  |   /media/      images, after FastAPI allows the viewer    |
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
  | Celery worker (default, notifications, email, compute)    |
  | Celery Beat (exactly one instance)                        |
  +---------------------------+-------------------------------+
                              v
  External: SMTP, Expo Push -> FCM (Android only)

  Offline (laptop): research/ simulation, pipelines, benchmarks, model training
```

---

## 4. Technology stack

Exact versions are pinned in `backend/uv.lock`, `research/uv.lock` and `pnpm-lock.yaml`.

| Layer | Choice |
|---|---|
| Web | React 19, Vite, TypeScript strict, React Router, Tailwind CSS v4, shadcn/ui on Radix, FullCalendar (standard), react-virtuoso, sonner. Full list: `web_architecture.md` §2 |
| Android | Expo 57, React Native 0.86, TypeScript, Expo Router, Reanimated, Zustand, expo-notifications, expo-secure-store, expo-image-picker |
| Shared by both clients | pnpm workspaces, TanStack Query, React Hook Form + zod, i18next, openapi-typescript + openapi-fetch |
| Backend | Python 3.14, FastAPI, Uvicorn, Pydantic v2, pydantic-settings, SQLAlchemy 2.0 sync, psycopg 3, Alembic, PyJWT, pwdlib (Argon2id), structlog, Pillow, OpenSkill |
| Async | Celery, Celery Beat, Redis 7 |
| Data | PostgreSQL 16, PostGIS, btree_gist, pg_stat_statements, pg_trgm (activity search) |
| Research (offline) | scikit-learn, LightGBM, CatBoost, OR-Tools CP-SAT, OpenSkill, Matplotlib, Hypothesis |
| Ops | Docker Compose, Nginx, Cloudflare in front, GitHub Actions |
| Quality | Ruff, mypy strict, import-linter, ESLint, Prettier, tsc, pytest, Vitest, Testing Library, MSW, Playwright, axe-core, node:test for the Android logic |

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
| auth | credentials, tokens, email verification, password reset and change |
| users | account, usernames, interests, category pins, settings, consent records, devices |
| regions | countries, states and areas: read-only reference data, no maps (ADR 0012) |
| media | uploads, image processing, storage paths for avatars, banners and activity photos (ADR 0023, ADR 0031) |
| activities | categories, tags, venues, activities, invitations and their redemptions |
| rsvp | registrations, capacity, waitlist, offers, RSVP levels, chosen reminders |
| checkin | the host's attendance verification, attendance labels, verification reminders |
| chat | messages, polls and votes, read state, mute, access derived from the RSVP |
| gear | gear checklist items, personal ticks, claims of shared items |
| notifications | the rules table, delivery in the app, by email and by push, receipts, the `.ics` file |
| share | public preview payloads, Open Graph rendering, click counts |
| recommend | candidates, ranking, requests, impressions |
| prediction | the host's shortfall warning for one activity (ADR 0029) |
| grouping | suggested and confirmed teams, match results and hidden ratings (ADR 0030) |
| profiles | the profile page: header, statistics and history, by `profile_visibility` |
| account | deleting an account: the request and the cleanup, through the services of the modules that own the data (ADR 0028) |
| operations | the owner's server commands (ADR 0026), run through `gatherx/cli.py`; every run is logged in `audit_logs` |

### 5.3 Dependency rules

Import rules are contracts in `backend/pyproject.toml`, checked by import-linter in CI. A module may
import the modules in the rows below it, never one above it or beside it.

```
account | operations | prediction | profiles
grouping
chat | checkin | gear | notifications | recommend | share
rsvp
activities | auth
media
users
regions                                  (imports no module, ADR 0012)
```

`prediction`, `profiles` and `grouping` read attendance labels through `checkin`. `recommend` never
observes RSVP writes (ADR 0014). `account` calls every module that keeps a person's data, and nothing
imports it. `cli` calls the services it needs.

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
| Time change | Every active RSVP user | The host; for a started activity, every account with a place; each user promoted |
| Capacity increase | Waitlisted users who may be promoted | The host; each user promoted, as above |
| Publish, host cancel | No user advisory lock | The host |
| Upload, replace or delete an activity cover photo (ADR 0031) | No user advisory lock | The host |
| Read or suggest teams | No user advisory lock; `FOR SHARE` on the activity | None |
| Confirm teams; enter or clear a result | No user advisory lock | The host |
| Attendance writes, reminder lookup | No user advisory lock | None beyond the foreign keys |
| Any notification written with one of these | None added | Its recipient; an account that is not active gets no notification |
| Chat message or system notice | No user advisory lock; `FOR UPDATE`, the clock read after it (ADR 0020 amendment) | None beyond the foreign keys |
| Delete an account | No activity lock, no user advisory lock | `FOR UPDATE` on that account, then its username key |
| Cleanup of a deleted account | One activity per transaction; a place is given up as for a leave | Each user promoted |

Applying a result to the ratings (ADR 0030) locks no activity: nothing changes a completed activity or
its result. It locks the activity's `team_formations` row, then holds the accounts in ascending id order,
skipping those that are not active, and then makes and locks their `skill_ratings` rows in the same order.
So a deletion comes either before, and the person gets no rating, or after, and its cleanup finds the row.

For a `40P01` deadlock, RSVP join, accept, cancel and expiry plus activity update
and transition retry once after rollback. Attendance listing uses a plain read.

#### Data ownership

A module writes its own tables. Cross-module writes go through the owning service.

| Owner | Tables |
|---|---|
| activities | activities, activity_invites, activity_invite_redemptions, categories, venues |
| auth | email_tokens, refresh_tokens |
| chat | chat_messages, chat_polls, chat_poll_options, chat_poll_votes, chat_user_state |
| checkin | attendance_events, attendance_labels |
| gear | gear_items, gear_checks, gear_claims |
| grouping | team_formations, team_members, skill_ratings |
| media | media_files |
| notifications | notifications |
| operations | audit_logs |
| outbox | outbox_events, scheduled_tasks |
| recommend | recommendation_requests, recommendation_candidates, recommendation_impressions |
| regions | regions (shared reference data) |
| rsvp | rsvps, rsvp_status_history, rsvp_request_receipts, rsvp_reminders |
| share | share_clicks |
| users | users, user_interests, user_category_prefs, user_settings, consent_records, device_tokens, username_history |

New outbox producers use the insertion helper of `outbox`. Known debt: `rsvp`, `notifications` and
`checkin` still insert their outbox events and scheduled tasks with their own SQL.

---

## 6. Data model

Conventions: UUID primary keys; `created_at`/`updated_at` as `timestamptz` UTC;
enums as CHECK constraints; FKs `NOT NULL` unless stated. The migrations in
`database/migrations/` are the exact schema; this section explains it. "Unused" marks a column that was
made for a feature that was cut (D-45).

Extensions: `postgis`, `btree_gist`, `pg_trgm`, `pg_stat_statements`
(requires `shared_preload_libraries = 'pg_stat_statements'`).

### 6.1 Identity

```
users              id, email (stored lowercase, UNIQUE), email_verified_at NULL,
                   password_hash NULL  -- NULL only for deleted tombstones
                   username (stored lowercase, UNIQUE, ^[a-z0-9_]{3,20}$), username_changed_at NULL,
                   -- changeable once every 30 days
                   display_name, bio (<= 160 chars) NULL, avatar_media_id NULL, banner_media_id NULL,
                   home_area_id NULL  -- regions row with level = area; no longer asked or used for
                                      -- browsing (ADR 0027); kept for legacy rows
                   profile_location_id NULL  -- migration 0041 (ADR 0027): a region id, an area at
                                             -- the finest, shown on the profile
                   home_point geography(Point,4326) NULL  -- rounded to ~1 km; no client sends it today
                   account_status (active|disabled|deleted), created_at, updated_at,
                   deleted_at NULL, cleanup_finished_at NULL   -- migration 0042, ADR 0028
                   -- a deleted account stays as a tombstone: every personal column above is NULL
                   -- (CHECK ck_users_personal_data); email, password_hash and display_name are NULL
                   -- only for it
user_interests     user_id, category_id                                    PK(user_id, category_id)
                   -- there is no roles table and no stored skill of a person (ADR 0026,
                   -- migrations 0034 and 0037)
user_category_prefs user_id, category_id, position   PK(user_id, category_id)  -- pinned Explore tabs
user_settings      user_id PK, locale (en|zh-CN|ms), theme (system|light|dark),
                   profile_visibility (everyone|members|private) DEFAULT 'everyone',
                   invite_policy (everyone|played_with|nobody) DEFAULT 'everyone',  -- unused: a person is
                   -- never invited by name, an invitation is a link
                   email_notifications bool DEFAULT true,   -- the person's own reminders only (INV-24)
                   push_notifications bool DEFAULT true,    -- the person's own reminders only (0046)
                   extra_reminder_offsets int[] DEFAULT '{}'  -- minutes before start, from {30, 60, 180}
                   browse_region_id NULL  -- migration 0040 (ADR 0027): country, state or area;
                                          -- NULL = all of Malaysia; seen only by its owner
username_history   old_username UNIQUE, user_id, changed_at   -- old names redirect for 90 days, only
                   -- for a viewer who may see the profile; others get the same 404. Old names stay
                   -- reserved for good and never go to anyone else. When the account is deleted its
                   -- name is added here and no name of it redirects any more (D-39, ADR 0028)
consent_records    id, user_id, consent_type (terms|research), consent_version,
                   granted_at, withdrawn_at NULL  -- no client asks for research consent, so research rows are
                   -- never written in production (§14)
refresh_tokens     id, user_id, family_id, token_hash UNIQUE, expires_at,
                   revoked_at NULL, replaced_by_id NULL
email_tokens       id, user_id, purpose (verify_email|reset_password; change_email unused), token_hash UNIQUE,
                   new_email NULL (unused), expires_at, used_at NULL, created_at
device_tokens      id, user_id, expo_token UNIQUE, push_capable, generation, last_seen_at,
                   revoked_at NULL                                                  (Android)
media_files        id, owner_id, kind (avatar|banner|cover), path, width, height, bytes, created_at
                   -- avatar 400x400, banner 1500x500, cover 1600x900, sRGB WebP (CHECK on kind and
                   -- size; cover: migration 0045, ADR 0031)
```

### 6.2 Regions, categories and activities

```
regions            id, parent_id NULL, level (country|state|area), code UNIQUE (e.g. my-kl-bangsar),
                   name, centroid geography(Point,4326) NULL, sort_order     -- seeded, no geocoding API
categories         id, code UNIQUE, name, is_outdoor, is_pilot bool (sorts these first),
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
                   meeting_point NULL, tags text[],   -- migration 0039
                   visibility (public|unlisted|invite_only) DEFAULT 'public',
                   opened_to_public bool DEFAULT false,
                   time_range tstzrange, min_players, max_players, waitlist_capacity,
                   fee_minor_units int, currency char(3) DEFAULT 'MYR', payment_note NULL,
                   level (all_levels|beginner|intermediate|advanced) NOT NULL DEFAULT 'all_levels'
                   -- ADR 0026, migration 0037: replaces skill_min, skill_max; every category,
                   -- All levels by default; older activities became All levels
                   status (draft|published|cancelled|completed),
                   teams_enabled bool DEFAULT false,   -- the host's switch for teams (ADR 0030, 0043)
                   cover_media_id NULL REFERENCES media_files(id) ON DELETE SET NULL,
                   -- the host's optional photo (ADR 0031, 0045), partial UNIQUE where not null;
                   -- cleared when the activity is cancelled and when the host's account is deleted
                   create_key NULL, create_fingerprint NULL,   -- a repeated create request with the
                   -- same key answers with the same activity
                   version int,           -- optimistic concurrency, bumped on every edit
                   cancellation_reason text NULL, cancelled_after_start bool DEFAULT false,
                   schedule_version int DEFAULT 1,   -- bumped when time_range or venue changes
                   created_at, updated_at, cancelled_at NULL,
                   taken_down_at NULL    -- by a server command (0047); equal to cancelled_at
                   -- when that cancelled it, alone when the activity had already ended
                   CHECK min_players > 0; CHECK max_players >= min_players;
                   CHECK fee_minor_units >= 0; CHECK waitlist_capacity >= 0;
                   CHECK NOT isempty(time_range)
                   GiST(time_range); INDEX(status, organiser_id); INDEX(category_id, status);
                   trigram INDEX(title)
activity_invites   id, activity_id, token_hash UNIQUE (SHA-256), created_by, expires_at,
                   max_uses NULL, use_count DEFAULT 0, revoked_at NULL
activity_invite_redemptions  invite_id, user_id, PRIMARY KEY (invite_id, user_id)
```

- Slots = `max_players`; fee 0 = free; waitlist exists when `waitlist_capacity > 0`.
- Price is information only. After a participant confirms, the fee may stay the same or decrease.
  Category and currency are fixed after publication. Payment notes are visible to confirmed
  participants and the host (INV-20).
- The owner can take a published activity down with a server command. Before its end this is
  a cancellation without a reason, whatever the host's account status. After its end the status, the
  bookings and the attendance stay, the photo goes, the host can no longer edit it, and only the host
  and the confirmed members can open it: everyone else gets 404, and it leaves the profile history that
  others see, but not the statistics.
- Persist cancellation_reason and cancelled_after_start in the activity cancellation transaction.
  A host may cancel before the start. Between the start and the verification deadline, cancel
  only with a reason and a declaration that the activity did not take place, and only before
  any check-in or host verification. The signed-in cancelled detail may show the reason to
  everyone who can open it. Share previews, Open Graph and iCalendar omit it (D-08).
- Venue names are unique per creator and area, case-insensitively. Suggest venues in the selected area only if the viewer created them or they were used in an activity the viewer hosted or participated in as a confirmed or offered member. Apply the same permission to explicit venue IDs on create and edit.

### 6.3 Participation and attendance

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
                   invite_id NULL, first_chat_access_at NULL, cancelled_with_seat, version
                   UNIQUE(activity_id, user_id)
                   EXCLUDE USING gist (user_id WITH =, time_range WITH &&)
                     WHERE (status IN ('confirmed','offered'))
                   INDEX(activity_id, status, queued_at); INDEX(user_id, status)
rsvp_status_history id, rsvp_id, from_status, to_status, reason, actor_id NULL,
                   source NULL CHECK (for_you|explore|search|share_link|other),
                   impression_id NULL → recommendation_impressions ON DELETE SET NULL,
                   created_at
                   -- source and impression_id: set only on a join's row, only with active
                   -- research consent; impression_id only when it was served to that user
                   -- for that activity. Withdrawal clears both (ADR 0014).
attendance_events  id, rsvp_id, event_type (verified_present|verified_absent|correction; the
                   check-in types are unused), distance_m NULL, accuracy_m NULL (unused),
                   actor_id NULL, correction_reason NULL, recorded_at
attendance_labels  id, rsvp_id, label (attended|no_show|unknown|excused|not_applicable),
                   label_version, source (checkin|organiser|timeout|system),  -- organiser means the host
                   verified_by NULL, verified_at NULL, supersedes_id NULL, created_at
                   UNIQUE(rsvp_id, label_version)
```

`attendance_labels` is authoritative; `rsvps.attendance_status` is a cache.

### 6.4 Communication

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
scheduled_tasks    id, kind (t24_standard|t2_standard|user_reminder|offer_expiry|label_finalise|
                   receipt_check|verify_reminder|verify_last_call),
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
                   --   | email_unverified | no_recipient | email_retired (queued before
                   --   2026-12-30, of a kind no longer emailed); a push: push_opt_out | stale | expired
                   --   | no_recipient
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

### 6.5 Recommendation

```
recommendation_requests    id, request_id, user_id, ranker_version, config_hash, feature_schema,
                           params_hash NULL (old snapshots), experiment_assignment_id NULL (unused),
                           candidate_count (all eligible),
                           context jsonb (pins and their source, home area, interests; from
                           rq1-candidate-v3: interests and browse region, ADR 0027;
                           rq1-candidate-v4 and rq1-candidate-v5 add the ranker's `signals`),
                           generated_at
recommendation_candidates  recommendation_request_id, activity_id, rank, score,
                           features jsonb (values read at generated_at, INV-10)
                           PK(recommendation_request_id, activity_id),
                           UNIQUE(recommendation_request_id, rank)   -- at most 200 per request
recommendation_impressions id, recommendation_request_id, activity_id, position,
                           relevance_score, final_score, interleave_team NULL (unused),
                           served_at, viewed_at NULL, clicked_at NULL
                           UNIQUE(recommendation_request_id, activity_id),
                           UNIQUE(recommendation_request_id, position)
```

Candidates are every eligible activity up to 200 in the serving ranker's order; `candidate_count`
keeps the total when more are eligible. All three tables are research data (§15.4, ADR 0014).
Requests, including empty ones, are stored only while the person's research consent is active. No
client asks for that consent since the online experiment was cut, so in production the ranking runs for
everyone and these tables stay empty. A request can
be reused for ten minutes when its inputs match and its served activities are still eligible
(ADR 0015). Making a published activity public changes the reuse inputs for matching
category and area filters. Joins are attributed offline (§11.2).

### 6.6 Prediction

No table. The host's shortfall warning is computed when the host opens the page and is neither stored nor
logged (ADR 0029, §12). The tables planned for model versions, scheduled predictions and interventions
were cut with the online experiment (D-45).

### 6.7 Grouping (ADR 0030)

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
of completed activities in the same category. `places` has the place of each team, team 1 first; teams that
drew share one and the next is skipped (1, 1, 3). `rated_at` says when they moved the ratings, also when
fewer than two teams had people to compare. A `skill_ratings` row exists only after a first result, and
no API returns it (INV-31).

### 6.8 Experiments: cut

No table. The online experiment tables (experiments, frozen configs, assignments) were designed and cut
(D-45, §14).

### 6.9 Infrastructure

There is no reporting or blocking of users (ADR 0026).

```
outbox_events      id, event_type, event_version, aggregate_type, aggregate_id,
                   payload jsonb, correlation_id, idempotency_key UNIQUE,
                   status (pending|processing|published|retry_pending|failed),
                   attempts, available_at, locked_until NULL, published_at NULL,
                   last_error NULL, created_at
                   partial INDEX(available_at) WHERE status IN ('pending','retry_pending')
audit_logs         id, actor_id, action, entity_type, entity_id, request_id,
                   metadata jsonb, created_at       -- every server command, ids and counts only
                   -- (INV-16); actor_id NULL: the owner has no account there
share_clicks       link_type (activity|profile), target_id, ref_user_id (nil UUID when none; the
                   -- clicks of a deleted account's links move there, ADR 0028),
                   day date (UTC), count int   PK(link_type, target_id, ref_user_id, day)
```

### 6.10 Analytics projections: cut

No materialized views and no research dashboard. The published research figures come from the offline
programs in `research/` (§14.5).

### 6.11 Gear checklist (ADR 0011)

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

Removed by ADR 0026. Migration 0032 created `badge_attendance` and `user_badges`; migration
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
(`host_plays`) happens in the publish transaction.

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
any non-terminal -> withdrawn                  (activity cancelled, host removal,
                                                time change that now conflicts)
join again: cancelled | expired | withdrawn (time_changed) -> as join, on the same row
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
- Re-joining after cancellation, an expired offer or a `time_changed` withdrawal reuses the row,
  resets `queued_at`, keeps no priority. An invite-only activity asks for the invite again, as for
  anyone without a place. A removal by the host is the exception: `viewer.actions` is empty,
  `join_blocked` is `removed` and joining returns `RSVP_BLOCKED_BY_ORGANISER` (404 when the
  activity is invite-only).
- A time change raises the version of every active RSVP. An offer that is still `offered` and
  before its deadline stays open: the inbox returns it with the current version to accept, and its
  unsent push is still sent.
- A started activity moved to a new time (the new start is in the future) frees, in the same
  transaction, the places of deleted and deactivated accounts, by the leave and promotion rules
  (ADR 0028 addendum, item 9). The accounts of all active places are held (`FOR KEY SHARE`).
- A capacity below `confirmed + offered` is rejected (`CAPACITY_BELOW_OCCUPIED`), so an open offer keeps its place. A
  waitlist limit below the number of people waiting is rejected (`WAITLIST_FULL`).
- After a time change an open offer keeps its deadline or gets the earlier new cutoff, never a later one.
- Promotion offers the place to the oldest waiting person who has no time conflict. Someone who is skipped keeps their
  position.
- An idempotency key belongs to the signed-in user and the operation. The same key with the same target and version
  returns the first answer; with another target or version it is 422. A failed transaction keeps no receipt. Join sends
  the activity version, accept and cancel the RSVP version.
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
  message and notifies participants (in the app and by push; no email).

### 7.3 Attendance label (D-02)

```
pending -> attended | no_show | unknown | not_applicable   (versioned)
```

`excused` exists in the schema, but no screen or endpoint sets it.

`pending` is the initial `rsvps.attendance_status` cache with no label row.

| Evidence | Label | Source |
|---|---|---|
| Host verification within 24 h after end | attended / no_show | organiser (means the host) |
| No verification after 24 h | unknown | timeout |
| Activity cancelled | not_applicable | system |

The host confirms attendance by hand; there is no QR or GPS check-in. Every participant is resolved
explicitly (present or absent). A bulk "mark remaining present" action is allowed and recorded in
`attendance_events`.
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
`organiser` (ui-spec ActivityStats).

Host verification and its corrections change the attendance labels and emit no event.

Verification reminders: at the
activity's end the host gets an in-app notification to verify before the 24 h deadline
(`verify_reminder`), and one more 4 h before the deadline if anyone is still pending
(`verify_last_call`). They are rescheduled with `schedule_version` and cancelled with the activity,
like `label_finalise`.

### 7.4 Teams (ADR 0030)

```
no teams -> confirmed          (the host sends every confirmed person exactly once)
confirmed -> confirmed         (again, until the activity ends or a result is entered)
confirmed -> with a result     (from the start until 24 h after the end; may change or be cleared)
with a result -> rated         (once, after attendance is finalised, §7.3)
```

Clearing the result opens the teams again until the activity ends. An activity that has started can still
be moved to a later time (§7.2); its result is then removed, because it was not played yet. The worker
applies the result in the job that finalises attendance; a later attempt of that job finishes what an
interrupted one left.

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

Tests named `test_invXX_*` check them.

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
| INV-09 | The result of an activity changes each person's rating at most once (ADR 0030) |
| INV-10 | A prediction uses only data with timestamp <= `feature_cutoff_at` |
| INV-11 | `attendance_labels` is authoritative; `unknown` is never a negative training example |
| INV-12 | A frozen experiment config is immutable; each unit has exactly one stable assignment per experiment. The online part is not used (§14); published research configs, data and results stay immutable |
| INV-13 | No UI or API shows an individual's attendance probability or risk. The host sees only an activity-level shortfall warning, in words and never as a percentage, and not when so few people have joined that it would point to one person (at least five participants besides the host, ADR 0029) |
| INV-14 | Every grouping output assigns each participant exactly once and matches the team size vector. Teams the host confirms have each confirmed person exactly once and no empty team; their sizes may differ (ADR 0030) |
| INV-15 | All timestamps are UTC `timestamptz`; ranges are half-open `[start, end)` |
| INV-16 | Logs and exports never contain tokens, passwords or precise coordinates |
| INV-17 | Losing Redis loses no business data |
| INV-18 | Money is stored as integer minor units |
| INV-19 | Chat reads and writes derive access from the host, confirmed RSVPs or strictly unexpired offers on every request. Former members can read a cancelled chat only if that cancellation withdrew their valid seat or offer. There is no separate membership table. Revocation ends live subscriptions. Polls and gear apply the active membership rule |
| INV-20 | Nearby searches use the venue area centroid for radius membership for every viewer, including the host. Android results near the radius boundary may change. Venue IDs remain visible in activity responses. Activity list and detail return a null venue address and the venue area's centroid (numeric latitude and longitude) to non-members, including waitlisted users. Hosts and confirmed or offered participants receive the venue address and coordinates. Activity share previews and Open Graph use a dedicated allowlist for every viewer and omit addresses, venue and area coordinates, payment notes, participant identities, chat and cancellation reasons (D-08). Profile previews respect profile visibility. Invite tokens are stored only as SHA-256 hashes |
| INV-21 | Public URLs use `public_slug` or `username`, never internal ids |
| INV-22 | Chat bodies, poll questions and poll options are plain text on every client; no HTML or markdown rendering. A poll is a message of kind `poll`; its options and counts render from structured fields, never parsed from text |
| INV-23 | Every uploaded image is decoded and re-encoded server-side (WebP), EXIF removed, size and dimensions capped; original bytes are never served |
| INV-24 | Activity-critical notifications (offers, cancellation, removal by the host, time or venue change, reconfirmation requests, standard T-24h and T-2h reminders) are never suppressed by mute or notification settings. They are told in the app and by push; of them only the standard T-24h reminder is also emailed (owner, 2026-12-30). Email opt-out covers non-critical email only, which is the reminders a person set, and push opt-out covers only those reminders too; a host who plays gets the in-app notice of their own change but no push; an activity that the owner takes down (T-W8.05) and a host's own cancellation are both told in the app and by push, never by email; every attempt is logged so delivery rates can be reported |
| INV-25 | Muting a chat suppresses only chat-message notifications |
| INV-26 | A host seat counts toward capacity. Hosts cannot verify their own attendance. Exclude host seats from RQ2 training and evaluation |
| INV-27 | One vote per (poll, user), changeable only before `closes_at` and while the chat is writable. A vote counts only while its voter is the host or holds a live seat that began no later than the vote; a poll that has ended keeps its result |
| INV-28 | A shared gear item has at most one claimant |
| INV-29 | An RSVP level is seen only by its participant and the activity's host. No other member, waitlisted or removed participant, non-member or logged-out viewer gets it from any endpoint, realtime event, notification or share preview (ADR 0026) |
| INV-30 | After an account is deleted or deactivated, every entry point refuses it at once: refresh tokens, access tokens already issued (on their next use, not at expiry), WebSocket tickets and open sockets, chat REST, the host's actions and push (ADR 0028) |
| INV-31 | A person's rating never leaves the server: no API answer, realtime event, notification, log line or export has a rating, a team strength or a balance number, not for the host and not for the person (ADR 0030) |

---

## 9. API contract

### 9.1 Conventions

- Prefix `/api/v1/`. JSON only. OpenAPI snapshot committed at `docs/api/openapi.json`.
- Auth: mobile `Authorization: Bearer`; web httpOnly cookies (access and refresh) + CSRF token
  header + Origin check (§15.1). The same endpoints serve both clients.
- `{id}` for activities accepts the UUID or the `public_slug`; web URLs always use the slug (INV-21).
- Share HTML and its public API need no authentication. Nginx rate limits them per IP.
- Uploads are `multipart/form-data` to `/users/me/avatar`, `/users/me/banner` and
  `/activities/{id}/cover` only, up to 1, 2 and 5 MiB (INV-23).
- Lists: keyset pagination `?cursor=<opaque>&limit=20` (max 100), response has `next_cursor`.
- Clients send `Idempotency-Key` on RSVP creation and accept; chat uses `client_message_id`.
- Optimistic concurrency on activity edits: request carries `version`; mismatch returns `STALE_ACTIVITY_VERSION`.

### 9.2 Error envelope

```json
{ "error": { "code": "RSVP_TIME_CONFLICT", "message": "...", "request_id": "req_...", "details": {} } }
```

| Area | Codes |
|---|---|
| General | `AUTH_REQUIRED`, `PERMISSION_DENIED`, `VALIDATION_FAILED`, `RATE_LIMITED`, `IDEMPOTENCY_CONFLICT`, `SERVICE_UNAVAILABLE`, `DEPENDENCY_UNAVAILABLE`, `INTERNAL_ERROR` |
| Account | `EMAIL_NOT_VERIFIED`, `WRONG_PASSWORD`, `USERNAME_TAKEN`, `USERNAME_CHANGE_TOO_SOON`, `PROFILE_NOT_FOUND`, `HOSTING_NOT_ENDED` (409 on `DELETE /users/me`; the body also has `activities`, the ones to cancel or wait for), `DEVICE_NOT_FOUND`, `DEVICE_REGISTRATION_CONFLICT` |
| Activities | `ACTIVITY_NOT_FOUND`, `ACTIVITY_CANCELLED`, `ACTIVITY_CANCELLATION_NOT_ALLOWED`, `ACTIVITY_FEE_INCREASE`, `ACTIVITY_VISIBILITY_CANNOT_NARROW`, `CAPACITY_BELOW_CONFIRMED`, `CAPACITY_BELOW_OCCUPIED`, `STALE_ACTIVITY_VERSION`, `VENUE_SUPERSEDED` |
| RSVP | `ACTIVITY_FULL`, `WAITLIST_FULL`, `RSVP_TIME_CONFLICT`, `RSVP_INVALID_TRANSITION`, `RSVP_BLOCKED_BY_ORGANISER`, `HOST_CANNOT_LEAVE`, `OFFER_EXPIRED`, `LEVEL_REQUIRED`, `LEVEL_NOT_ASKED` |
| Invitations | `INVITE_INVALID`, `INVITE_EXPIRED`, `INVITE_REVOKED`, `INVITE_EXHAUSTED` |
| Attendance | `ATTENDANCE_NOT_FOUND`, `ATTENDANCE_ALREADY_RECORDED`, `ATTENDANCE_VERIFICATION_CLOSED`, `STALE_ATTENDANCE_VERSION` |
| Chat, gear, notifications | `CHAT_NOT_ALLOWED`, `CHAT_READ_ONLY`, `POLL_CLOSED`, `POLL_LIMIT_REACHED`, `GEAR_ALREADY_CLAIMED`, `NOTIFICATION_NOT_FOUND` |
| Teams (all 409, §9.3) | `TEAMS_LOCKED`, `TEAMS_OUT_OF_DATE`, `TEAMS_TOO_FEW_PEOPLE`, `TEAMS_RESULT_CLOSED` |
| Images | `MEDIA_INVALID_UPLOAD`, `MEDIA_UNSUPPORTED_IMAGE`, `MEDIA_TOO_LARGE`, `MEDIA_NOT_FOUND`, `MEDIA_UNAVAILABLE` |

### 9.3 Endpoints

The generated contract with every field is `docs/api/openapi.json`. Paths below have the prefix
`/api/v1` unless they are marked.

```
POST   /auth/register | /auth/login | /auth/refresh | /auth/logout        GET /auth/csrf   (web)
POST   /auth/verify-email | /auth/resend-verification
POST   /auth/forgot-password | /auth/reset-password | /auth/change-password
GET    /users/me                        PATCH /users/me          PUT /users/me/username
DELETE /users/me                        (body: the password; 204, no grace period, ADR 0028)
PUT    /users/me/interests              GET | PUT /users/me/category-prefs
PUT    /users/me/categories             (interests and pins together)
GET    /users/me/settings               PATCH /users/me/settings
POST   | DELETE /users/me/avatar        POST | DELETE /users/me/banner
GET    /users/me/rsvps
GET    /users/{username}                (fields depend on profile_visibility; an old username redirects
                                        for 90 days)
GET    /users/{username}/history        GET /users/{username}/stats
POST   /consents                        DELETE /consents/{id}   (no client asks for research consent)
POST   /devices                         DELETE /devices/{id}                (Android)
GET    /regions                         GET /categories          GET /activity-tags
GET    /venues?area_id=                 POST /venues             PATCH /venues/{id}/address
GET    /activities                      POST  /activities        GET /activities/home-sections
GET    /activities/{id}                 PATCH /activities/{id}
POST   /activities/{id}/publish         POST  /activities/{id}/cancel
POST   /activities/{id}/cover[?version=] DELETE /activities/{id}/cover (host; ADR 0031; a stale version
                                        is STALE_ACTIVITY_VERSION)
GET    /activities/{id}/ics
GET    /activities/{id}/invites                           (host-only metadata)
POST   /activities/{id}/invites                           (host, returns the secret once)
DELETE /activities/{id}/invites/{invite_id}               (host)
POST   /activities/{reference}/invites/redeem             (signed-in, UUID or slug, preview)
GET    /recommendations                 POST  /recommendations/events
POST   /activities/{id}/rsvps           GET   /activities/{id}/rsvps        (host)
POST   /activities/{id}/rsvps/{rsvp_id}/remove            (host removes a participant)
PUT    /rsvps/{id}/reminders            (extra reminder offsets for one RSVP)
PUT    /rsvps/{id}/level                (the participant changes their own level until the start)
POST   /rsvps/{id}/accept | /rsvps/{id}/cancel
GET    /activities/{id}/attendance      PUT   /activities/{id}/attendance    (host verification)
GET    /chats                           (my chats with unread count, last message, mute state)
GET    /activities/{id}/messages        POST  /activities/{id}/messages
POST   /activities/{id}/chat/read       PUT   /activities/{id}/chat/mute
POST   /activities/{id}/polls           PUT | DELETE /activities/{id}/polls/{message_id}/vote   (members)
GET    /activities/{id}/gear            POST  /activities/{id}/gear        (members; POST host)
PATCH  /activities/{id}/gear/{item_id}  DELETE /activities/{id}/gear/{item_id}   (host)
PUT    /activities/{id}/gear/{item_id}/check | /claim   DELETE .../check | .../claim (members)
PATCH  /activities/{id}/gear/{item_id}/claim              (claimant acknowledges the displayed version)
POST   /activities/{id}/teams/suggestion                  (host; not stored)
GET    /activities/{id}/teams           (members and host; the host also gets who has no team yet)
PUT    /activities/{id}/teams           (host; confirms the whole assignment)
PUT    /activities/{id}/teams/result    (host; enters, changes or clears the places)
GET    /activities/{id}/risk            (host; activity-level shortfall warning only, INV-13)
GET    /notifications                   POST  /notifications/{id}/opened   POST /notifications/read-all
POST   /ws-tickets                      (short-lived WebSocket ticket)
GET    /share/activity/{slug}           (public activity preview)
POST   /share/activity/{slug}/click     (public daily aggregate)

Without the prefix:
GET    /share/activity/{slug}           (public HTML with Open Graph and browser handoff)
GET    /media/{kind}/{file_id}.webp     (after an authorization check, ADR 0023)
GET    /health/live                     GET   /health/ready
```

Changes to the API are additive. The one exception was ADR 0026, which lists what it removed. The
owner's server commands have no HTTP endpoint.

- **Join body:** `POST /activities/{id}/rsvps` takes `{version, source?, impression_id?}`.
  `source` and `impression_id` are optional. It also takes
  `level` (beginner | intermediate | advanced): required where the category asks
  (`LEVEL_REQUIRED`, 422), refused where it does not or for the host (`LEVEL_NOT_ASKED`, 422); the
  same idempotency key with another level is `IDEMPOTENCY_CONFLICT` (409), compared before the
  version, and the web then reads the saved place instead of joining again. A level never blocks
  joining, the waitlist, promotion or accepting an offer; accepting asks nothing and keeps the
  waitlist level. `PUT /rsvps/{id}/level` `{level}` changes it while the RSVP is active and before
  the start, without notifying the host and without bumping the activity version.
- **`ActivityView.viewer`:** every activity response for a signed-in viewer carries
  `{role, actions, join_blocked, rsvp}`, null without a session.
  - `role`: host | member | offered | waitlisted | visitor.
  - `actions`: join | join_waitlist | accept_offer | decline_offer | leave | manage (open-ended,
    additive).
  - `join_blocked`: why a visitor cannot join (email_not_verified | full | started | cancelled |
    invite_required | removed), or null. A level mismatch never blocks joining (ADR 0026). A time clash is not predicted; the
    join answer reports it.
  - `last_level`: the viewer's last level given in this category, to pre-fill the choice,
    or null.
  - `rsvp`: the viewer's active RSVP (id, status, version, queued_at, offer_expires_at, `level`
    (the viewer's own), and
    `position` for a waitlisted RSVP: 1 + the waitlisted RSVPs ahead in offer order
    `(queued_at, id)`, computed when read and never stored).
  - Clients show actions from this field and hold no permission logic of their own.
- **`ActivityView.asks_level`:** every activity response carries its category's
  `asks_level`, so the detail and the invite preview say whether joining, the waitlist and a level
  change ask the participant's level without a categories request.
- **Teams:** `ActivityView.teams_enabled` is the host's switch, optional on create and edit.
  `GET /activities/{id}/teams` returns `{version, confirmed_at, teams, without_team, roster_token,
  can_edit, places, can_set_result}`. `teams` is null until the host has confirmed, while teams are off and after a cancellation, with `version` 0;
  that is an answer, not an error. `without_team` and `roster_token` are for the host only. A person is
  `{rsvp_id, display_name, is_deleted, is_organiser}`, with the `rsvp_id` of the roster and never a level
  (INV-29). `POST .../suggestion` `{team_count}` returns `{teams, roster_token}` and
  saves nothing; at most 30 in 10 minutes for each host (429 `RATE_LIMITED`, §15.2).
  `PUT .../teams` `{version, roster_token, teams: [[rsvp_id]]}` saves every confirmed person exactly
  once; sending the saved teams again changes nothing. `roster_token` stands for the confirmed seats and
  when each began, never for a level; the host sends the one from the answer their teams are based on.
  Conflicts: `TEAMS_OUT_OF_DATE` (somebody left, arrived, or left and came back, or the teams were
  confirmed elsewhere: read again), `TEAMS_TOO_FEW_PEOPLE` (at least 4 people, and 2 for each
  team), `TEAMS_LOCKED` (teams off or with a result, not published, or ended), `ACTIVITY_CANCELLED`.
  `PUT .../teams/result` `{version, places}` saves one place for each team, team 1 first, and answers like
  the GET; `places: null` clears the result. It is open from the start until 24 hours after the end
  (`can_set_result`), else `TEAMS_RESULT_CLOSED`; another version of the teams is `TEAMS_OUT_OF_DATE`.
  Members see `places`. Nobody is told about a result, and no answer says anything about a rating (INV-31).
- **Notifications:** `GET /notifications?cursor=&limit=` (1 to 50) returns the caller's
  in-app rows, newest first, never research snapshots: `{items, next_cursor, unread_count}`. An
  item is `{id, kind, created_at, read_at, activity {id, public_slug, title, starts_at, status},
  offer}`; `offer {rsvp_id, version, expires_at}` is set only while the caller's offer on that
  booking is open, with the version the RSVP has now. The client writes the text from `kind`; rows store none.
  `POST /notifications/{id}/opened` sets `read_at` once (204; 404 `NOTIFICATION_NOT_FOUND` for any
  row not in the caller's list). `POST /notifications/read-all` marks rows made up to now and
  returns `{unread_count}`. There is no archive.

### 9.4 WebSocket

- `/ws/me` is the only WebSocket route, for the web and Android (ADR 0025): one connection per client for every activity the user can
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
  `activity.updated`, `activity.cancelled`, `notification.created`. The gear list has no event: clients refetch on focus and after a conflict. Teams have none either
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

A request that commits an `rsvp.updated` event, a chat message, a poll change or a chat notice wakes
the dispatcher right after its commit, and so does the job that ends an offer, so these events go out
at once. The wake-up is best effort: a transaction that rolled back sends none, a failed one changes
nothing for the caller, and Beat finds what it missed. An `activity.updated` event alone (a new
title, for example) waits for Beat.

An event or a reminder that queued a push wakes the push dispatcher in the same way, once per run.
A run of the outbox, `scheduled_tasks` or push dispatcher that ends before its queue is empty starts
the next one at once. A run takes 25 items at most and starts none after 60 s. A push run also ends
after two calls in a row that Expo did not answer; the rest waits for Beat (ADR 0022 addendum).

### 10.2 Idempotency keys

| Task | Key |
|---|---|
| Reminder (standard and user) | `rsvp_id:kind:schedule_version` (user reminders use kind `user_reminder:{offset}`) |
| Invite redemption | `invite_id:user_id` |
| Attendance finalisation | `activity_id:label_finalise:v{schedule_version}` |
| Verification reminders | `activity_id:verify_reminder:v{schedule_version}`, `activity_id:verify_last_call:v{schedule_version}` |
| Applying a result to the ratings | `team_formations.rated_at`, set in the same transaction |
| Recommendation event | `impression_id:event_type` |
| Outbox consumer | `consumer_name:event_id` |

External push can still duplicate on rare network failures; this is accepted and logged.

### 10.3 Queues and schedules

| Queue | Work |
|---|---|
| notifications | push and receipts (time-sensitive) |
| email | verification and reset mail on the same worker |
| compute | reserved for long calculations; no job uses it today |
| default | outbox dispatch, label finalisation, misc |

| Schedule | Frequency |
|---|---|
| Outbox dispatcher | every 1 min, plus a best-effort kick after the commit (§10.1) |
| scheduled_tasks dispatcher | every 1 min |
| Push dispatcher | every 1 min, plus a best-effort kick after the commit (§10.1) |
| Verification and reset email dispatcher | every 30 seconds, plus a best-effort kick after token commit |
| Push receipt check | every 15 min |
| Reminder email dispatcher | every 30 seconds |
| Account deletion check | every 10 min. Queues the cleanup of each deleted account that is not finished, from ten minutes after its deletion (ADR 0028 addendum) |
| Daily cleanup | 03:15 UTC. Chats and gear lists 30 days after the end or the cancellation (§15.4), notifications 90 days after the activity finished, addresses that waited for an activity to end after their creator's account was deleted, tokens expired at least 7 days ago, published or failed outbox events and succeeded or failed scheduled tasks older than 30 days, and RSVP idempotency receipts older than 7 days |

Celery Beat runs exactly one instance. Compute tasks have time limits so they never starve notifications.

#### Known retention limitation

Older failed outbox events and scheduled tasks have no recorded failure time. The 30-day
cleanup cutoff uses their last recorded runnable time: `available_at` for outbox events and
`next_attempt_at` (or `due_at` if absent) for scheduled tasks. New terminal failures record
the failure time in the retry scheduling field used by cleanup.

### 10.4 Redis

`maxmemory-policy noeviction`. In production Redis has 128 MB and writes nothing to disk
(`--save ""`): it holds the queues, WebSocket tickets, pub/sub and rate-limit counters, all of which can
be lost, because PostgreSQL keeps the outbox and the scheduled tasks (INV-17). Counters and tickets always
have a TTL.

---

## 11. RQ1 Recommendation

### 11.1 Pipeline

1. **Candidates (SQL):** published and `visibility = 'public'` (unlisted and invite-only never
   recommended), not started, in the user's place and categories (below), no time overlap with the
   user's confirmed/offered RSVPs, seat or waitlist available, not already joined.
   The venue's area is in the browse region, and the category is one of the interests (ADR 0027). All
   of Malaysia sets no limit, a state includes every area under it, and an area includes only its own
   activities. No radius is used, and neither `home_point` nor `home_area_id` decides which activities
   are candidates.
2. **Relevance:** `Rel = 0.30 I + 0.20 S + 0.20 D + 0.15 T + 0.10 F + 0.05 U`
   (interest, skill fit, distance decay, time preference, social, urgency), each normalised to [0, 1].
   These are the weights of the offline replay (§11.3). Production serves two versions of them,
   `weighted-mmr-serving-v1` (features `rq1-candidate-v4`) and `weighted-mmr-browse-v1`
   (`rq1-candidate-v5`): the skill weight is 0, because a person has no stored skill any more (ADR 0026)
   and `replay-v2` found no gain from the last level they gave; the distance weight is 0 in browse mode
   (ADR 0027). The remaining weights are renormalised to sum to 1, and each candidate has its `signals`
   in `features`.
   Missing signals for cold-start users: renormalise the remaining weights, never score as 0.
3. **MMR re-rank:** `MMR(a) = λ Rel(a) - (1 - λ) max_{b in S} Sim(a, b)`, λ = 0.70, greedy until K.
   `Sim(a, b) = 0.6 [same category] + 0.2 [same venue] + 0.2 [start times within 3 h]`.
4. Serve the top K (K = 10). Store request, candidate and impression data only with active
   research consent. Return null impression IDs to participants without active consent.

Weights, λ and Sim are fixed in code (`gatherx.ml.recommend.weighted` and
`gatherx.modules.recommend.scoring`).

### 11.2 Instrumentation

All of this needs active research consent, so nothing is recorded in production today (§6.5).

Web clients report `viewed_at` with IntersectionObserver and batch events to
`POST /recommendations/events` for cards with an impression ID. Explore and search are outside
impression tracking.

`served_at` (returned) -> `viewed_at` (card >= 50% visible for >= 1 s, reported by client)
-> `clicked_at`. A join is attributed offline by the analysis pipeline, never at runtime: an RSVP
within 24 h after the latest preceding impression of that activity for that user, using RSVP
timestamps and the RSVP `source`. `recommend` does not observe RSVP writes (ADR 0014).

### 11.3 Evaluation

| Method | Role |
|---|---|
| Chronological | Baseline A |
| Popularity | Baseline B |
| Weighted ranking (no MMR) | Ablation |
| Weighted ranking + MMR | Proposed |

NDCG@10 is the primary metric (D-06); Recall@10, intra-list diversity and category coverage are
secondary. In the replay (`replay-v1`, 1,140 evaluable requests in a simulated world, three seeds) the
pooled NDCG@10 was 0.265 for chronological, 0.279 for popularity, 0.508 for weighted alone and 0.478 for
weighted + MMR, which gives up a little relevance for a more varied list. Synthetic data shows how an
algorithm behaves, not user satisfaction. Protocol and results: `docs/research/rq1-recommendation.md`.

---

## 12. RQ2 Prediction and shortfall risk

Production computes only §12.3 and §12.6, for the host's warning (ADR 0029). The rest of this section is
the offline study.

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
reliability recomputed after the fact, statistics computed on the full dataset.

### 12.3 Bayesian reliability

Let `q_train` be the overall no-show rate among eligible verified participant outcomes in
the GatherX training period. For `0 < q_train < 1`, the no-show probability uses a
`Beta(10 × q_train, 10 × (1 − q_train))` prior. The attendance probability at cutoff is
`p_u = (attended + 10 × (1 − q_train)) / (attended + no_shows + 10)`, using only eligible
verified outcomes visible at that cutoff. Exclude `unknown` and host seats. A participant
without eligible history has `p_u = 1 − q_train`. In production `q_train` is the rolling average of the
eligible outcomes of the last 12 months, and there is no estimate before there are at least 30 outcomes
from at least 10 people with both results among them (ADR 0029). Individual probabilities stay internal
(INV-13) and never block anyone.

### 12.4 Evaluation

Brier score is the primary offline metric (D-06). Secondary analyses include
log loss, calibration curves, ROC-AUC, PR-AUC and ECE. Results: `docs/research/rq2-models.md` and
`docs/research/rq2-follow-up.md`.

### 12.5 Evidence and cold start

The evaluation has two layers (D-23). A third, a pilot with real events, was cut (D-45).

| Layer | Purpose |
|---|---|
| Kaggle medical appointments | Compare the classifiers and three baselines using features known by the day before the appointment and a chronological split. Appointment dates have day precision. |
| GatherX synthetic data | Verify T-24h/T-2h point-in-time features and the end-to-end workflow. |

Kaggle accuracy and calibration describe the appointment dataset. Participants, booking, reminders and
labels differ from recreational activities, so nothing here estimates how well the warning works for
GatherX activities. Medical features stay in the external comparison; the GatherX schema uses its own
feature contract.

On the features that GatherX could also have, the calibrated classifiers reached a test Brier score of 0.194,
against 0.239 for each person's historical rate and 0.194 for the overall rate: no clear gain over the overall
rate. Beta-Binomial reached 0.193, a small gain (0.0013, 95% interval 0.0008 to 0.0017). Production uses it
(D-24, ADR 0024): it is at least as good, can be explained, and needs no training on data that GatherX does
not have.

### 12.6 Risk engine

`E[X] = Σ p_i`; `Risk = P(X < m)`, m = `min_players`.
Use the posterior attendance probabilities from §12.3 for participant seats.
Poisson-binomial DP: `dp_i(k) = dp_{i-1}(k)(1 - p_i) + dp_{i-1}(k - 1) p_i`, O(N²) time, O(N) space.
Assumes conditional independence of attendance; this limitation is reported.

The host sees "may fall short" from 24 hours before the start, when `Risk > 0.25`, at least five people
besides the host are confirmed, at least `min_players` are booked, and the risk stays above 0.25 when any one person's
record is replaced by the average, so that the warning never rests on one person (ADR 0029, INV-13).

### 12.7 Interventions

Predicted absence never frees a seat. Only an actual cancellation does (ADR 0006). The warning is shown to
the host and nothing else follows from it: nobody is asked to reconfirm, and no participant gets a message
because of an estimate. The same rule holds for every activity.

The first design had two arms, with reconfirmation requests at T-24h and targeted reminders at T-2h below
an individual threshold of 0.70. It was cut (D-45).

Reminders that a participant chose (`rsvp_reminders`) are independent of any estimate. The host's own seat
(`is_organiser`) enters the risk engine with p = 1.

---

## 13. RQ3 Team formation

### 13.1 Problem

Given N participants, K teams, a skill value μ per participant, pair history and a team size
vector, minimise `F = α B_norm + β R_norm`, α + β = 1 (default α = 0.70, β = 0.30).

Online (ADR 0030), μ is the person's rating for the category and the level of the booking,
or the start of that level when they have no result yet (§13.4), in thousandths, because the search
counts in whole numbers. Teams exist only where the host turns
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
scored candidates per run. On three discrete levels (`levels-v1`, `docs/research/rq3-levels.md`) local search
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

The v1 and v2 results stay as measured. Methods include random sampling and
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

Online (ADR 0030, `gatherx.ml.ratings`): one rating per person, category and level. It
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


---

## 14. Experiments

The online experiments were designed and then cut (D-45, 2026-12-26): there are no arms, no
randomisation, no research consent flow, no pilot and no research export. Every ranking, warning and team
suggestion works the same way for everyone. All research evidence is offline.

### 14.1 What was planned

E-RQ1 would have interleaved two rankings per request. E-RQ2 (interventions, §12.7) and E-RQ3 (snake against
local search) would have formed a 2x2 factorial over activities. A rough calculation for E-RQ2 gave about 74
activities (no-show 25% to 15%, α = 0.05, power 0.8, 10 participants, ICC 0.05). The pilot was first
postponed because there were no testers yet (D-25), and then cut.

### 14.2 Assignment

Not built. No activity or person is assigned to anything.

### 14.3 Offline metrics

The primary metrics are RQ1 NDCG@10, RQ2 Brier score and RQ3 absolute `ΔF = F_snake − F_algorithm`
(D-06). RQ3 percentage improvement is secondary. Uncertainty is reported as effect sizes with 95%
intervals that resample the independent unit (synthetic users, dates or instances).

### 14.4 Framing

Offline results show how the methods behave on a public dataset and in simulated worlds. They do not show
that GatherX reduces no-shows, that people like the recommendations, or that teams feel fair. Those claims
need a study with real participants.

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

Every published run has a manifest like this in `research/artifacts/`. Published configs, data and results
never change; a new run gets a new version name. `code_commit` names a commit of the original
development repository.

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
There is no two-factor authentication, no sign-in with another provider, no list of sessions and no way to
change the email address (D-45).
Username: `^[a-z0-9_]{3,20}$`, reserved list; change once per 30 days, the old name redirects for 90
days and is never given to anyone else (D-39).

### 15.2 Authorisation

The columns are relations to one activity, not account types: there is one user type (ADR 0026).
A Member holds a confirmed seat or an unexpired offer (INV-19); the Host created the activity.

| Permission | Anonymous | Signed-in user | Member | Host |
|---|---|---|---|---|
| Open share links (limited preview, §6.2 and INV-20) | yes | yes | yes | yes |
| Discover, RSVP | | yes | yes | yes |
| Chat, start and vote in polls, read the gear list, tick or claim gear (INV-19) | | | yes | yes |
| Create an activity | | yes (verified email) | yes | yes |
| See the confirmed teams and their result (ADR 0030) | | | yes | yes |
| Manage the activity, upload or delete its cover photo (ADR 0031), edit the gear list, invites, remove participants, verify attendance, form teams, enter their result | | | | yes |
| See the activity-level shortfall warning (INV-13) | | | | yes |

Every resource check is object-level (ownership or RSVP state, INV-19). The server commands (deactivate
or restore an account, take down an activity, look at attendance records) are run by the owner over SSH
(ADR 0026).

Rate limits (Nginx plus Redis): auth endpoints per IP and per account; `/share/*` 60 requests per
minute per IP. Chat allows 10 messages per 10 seconds per user per activity and 20 per minute
per user across activities. Uploads are limited to 10 per hour per user. Each user
can create 10 activities and 20 venues per hour. Team suggestions 30 per 10 minutes
per host, over all their activities.

### 15.3 Check-in

There is no QR or GPS check-in (D-45). Attendance is recorded only by the host, by hand, within 24 hours
after the activity ends (§7.3). The QR code on the sign-in page points to the Android APK (`/download/`)
and has nothing to do with check-in.

### 15.4 Data handling

Home location rounded to ~1 km; chat (with polls and votes) and the gear
list deleted 30 days after scheduled end or actual cancellation, as applicable;
uploaded images (avatars, banners and activity photos)
re-encoded to sRGB WebP and stripped of EXIF/GPS (INV-23) and served through FastAPI at `/media/`
with authorization checks (ADR 0023, ADR 0031) and a content-security policy that blocks script
execution; activity cover photos are deleted on cancellation and host account deletion (ADR 0028,
ADR 0031); share pages expose only the fields allowed by
INV-20; share click counts are daily aggregates with no IP or user agent; deactivation hides the
profile and removes the user from discovery; deletion (ADR 0028) removes the
personal data at once with no grace period and keeps a tombstone, so kept records are pseudonymised,
not anonymised (the address of a venue that another open activity uses is cleared when that activity
is over); places in activities that have not started are given up, records of started and
ended ones stay unchanged, teams included, ratings are deleted (ADR 0030), and
votes are deleted only from polls that have not ended (INV-27). Withdrawing research consent deletes the
recommendation requests, candidates, impressions and notification snapshots in the same transaction
(ADR 0014, ADR 0022, ADR 0028). A push goes through Expo and Google, so its text is one fixed line with
nothing about the activity or a person (ADR 0022 addendum). Technical measures do not by themselves
establish PDPA or ethics compliance (D-05).

### 15.5 SQL construction

- Every value in a SQL statement is a bind parameter. Outside input is never formatted into SQL
  text, with or without an f-string.
- Identifiers that must be chosen at run time (a table, a column, a sort key, a direction) come
  only from a fixed allowlist in code, mapped from the request value; anything else is rejected.
- Prefer SQLAlchemy expressions; raw SQL uses `text()` with bound values.
- The security review (`docs/security/asvs-l1.md`) checked every SQL string built with an f-string
  against these rules.

---

## 16. Deployment and operations

### 16.1 Environments

Development: Docker Compose runs postgres, redis, mailpit, the Celery worker and Beat; FastAPI, Vite and
Expo run locally.
Production: one Azure VM behind Cloudflare, `compose.prod.yaml` with nginx, api, worker, beat, postgres
and redis; pinned images, volumes, healthchecks, restart policies, resource limits. TLS runs from the
browser to Cloudflare and from Cloudflare to Nginx with an origin certificate (Full strict).

### 16.2 Routes

```
/            web app static files (SPA fallback)
/share/activity/{slug}  FastAPI Open Graph HTML; browser handoff to /a/{slug}?preview=share
/api/v1/     FastAPI
/ws/         WebSocket (/ws/me, 1 h read timeout)
/media/      avatars, banners and activity photos, authorized by FastAPI (no script execution)
/download/   the signed Android APK (target of the QR code on the sign-in page)
/health/live, /health/ready
/docs        development only
```

There is no admin web route and no SQLAdmin (ADR 0026). The owner runs the server CLI over SSH.

### 16.3 Release process

Validate (lint, types) -> test (unit, integration, property, concurrency) -> contract and migration checks
-> build (web, images) -> back up -> stop Beat, worker and API -> migrate (one-off job, never on a worker
start) -> start the new containers -> smoke test -> roll back or fix forward. The commands are in
`infra/deploy/runbook.md`.

### 16.4 Targets and limits

Targets: API p95 < 300 ms (non-compute), availability 99.5%. They are goals, not measured results: there has
been no load test. The server is one VM and a single point of failure. A database dump is taken before every
migration; there is no scheduled off-site backup. There is no monitoring stack: the health endpoints, the
container health checks and the logs are looked at by hand.

### 16.5 Configuration

`.env.example` lists names only: `POSTGRES_PASSWORD`, `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`,
`EXPO_ACCESS_TOKEN`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_STARTTLS`, `MAIL_FROM`, `SMTP_USER`,
`SMTP_PASSWORD`, `APP_ENV`, `WEB_ORIGIN`, `MEDIA_ROOT`, `GATHERX_IMAGE_TAG`, `GATHERX_WEB_ROOT`,
`GATHERX_CERTS_DIR`, `GATHERX_DOWNLOAD_DIR`. Values never go into Git (INV-16).

### 16.6 Zero-cost choices

An Azure VM on student credit; a student domain; Cloudflare's free plan for DNS, TLS and caching; a
free SMTP plan (Resend) for the four kinds of email; Expo Push and Firebase Cloud Messaging for Android; Google
Maps search links built from the address text (no API key, no map embed); self-hosted fonts and a local
media volume instead of a CDN; GitHub Actions; local Android builds.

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
| Algorithms | INV-14 property tests; Poisson-binomial equals brute force for N <= 12; features have no future data (INV-10); offline runs reproducible from seed and version |
| End-to-end | register -> RSVP -> host attendance verification; full -> waitlist -> cancel -> promotion; create -> group -> result |
| Deployment | migrate from an empty database and from the previous revision; restore a dump; production smoke test |

Designing a test is not passing it. A requirement is met only when its test is green in CI.

---

## 18. Glossary

| Term | Meaning |
|---|---|
| Offer | a reserved seat given to a waitlisted user for a limited time |
| Feature cutoff | the latest timestamp a prediction may use |
| Lease | `locked_until` on a claimed task; expiry allows another worker to retry |
| Size vector | number of players per team for a given N and K |
| Host | the user who created an activity (`organiser_id`); may or may not hold a seat (`host_plays`) |
| Share link | Public URL `/share/activity/{slug}`. It shows a limited preview. An explicit active-account ref gets a daily count. |
| Invite token | random secret for `invite_only` activities, stored only as a SHA-256 hash |
| Area | a `regions` row of level `area` (for example Bangsar); the smallest location unit users pick |
| Level | the activity level a host picks (All levels, Beginner, Intermediate, Advanced) or the level a user gives at RSVP; it never blocks joining (ADR 0026) |
| Gear checklist | an activity's list of things to bring: personal items each member ticks, shared items one member claims |
| Poll | a chat message of kind `poll`: one question, 2 to 6 options, one changeable vote per member |

---

## 19. Version history

| Version | Date | What changed |
|---|---|---|
| 4.1 | 2026-12-31 | The RSVP rules of the finished Phase 4 plan moved into §7.2; `audit_logs.metadata` corrected |
| 4.0 | 2026-12-30 | Rewritten to the system as built; cut features summarised; no decision changed |
| 3.0 to 3.32 | up to 2026-12-30 | One user type, twelve categories, levels (ADR 0026); browse region (ADR 0027); account deletion (ADR 0028); shortfall warning (ADR 0029); teams and hidden ratings (ADR 0030); activity photos (ADR 0031); phone push and fewer emails (ADR 0022 addenda); server commands |
| 1.0 to 2.x | before 3.0 | First design: backend, RSVP and waitlist, realtime, research methods |
