# T-W0.02 Baseline audit

Read-only audit of the repo at commit `0f9e305` (branch `web/t-w0`) against `system_design.md`
v3.0 §6 (data model) and §9 (API contract), `web_architecture.md` §2 to §4 and §6, and
`web-roadmap.md`. No code changed. `§n` = system_design; `WA §n` = web_architecture.

## 1. Goal and method

Goal: an agent can name the next web task and every module it reuses from the repo alone
(W0 exit).

Method and validation:

| Check | Source | Result |
|---|---|---|
| Every web source file listed | `frontend/web/src/**` (11 files) | 11 rows in §2 |
| Every HTTP operation listed | `docs/api/openapi.json` (27 operations) + 1 WebSocket route | 28 rows in §3.1 |
| OpenAPI snapshot current | `uv run python -m gatherx.openapi` then `git status docs/api` | no diff |
| Generated client current | `pnpm --filter @gatherx/api-client generate` | no diff |
| Every migration listed | `database/migrations/versions/` (0001 to 0009) | 9 rows in §4.1 |
| Baseline checks | ruff, mypy, web/mobile tsc, pytest (`GATHERX_RUN_INTEGRATION=1`) | ruff ok, mypy 1 error (§8), tsc ok, 128 passed |

## 2. Web inventory and target (WA §3, §4)

Current routing: `main.tsx` switches on `window.location.pathname` (no router library).
Routes today: `/` (AuthPage), `/organiser` (lazy OrganiserPage), `/status` (ReadinessPage).

| File (lines) | What it does | Target location | New route | Task | Action |
|---|---|---|---|---|---|
| `main.tsx` (49) | Root render, path switch, inline `ReadinessPage` | `main.tsx` + `app/router.tsx`, `app/providers.tsx` | `/status` not in WA §4 (see Q4) | T-W1.01 | Move |
| `session.ts` (87) | Cookie session: CSRF fetch and header, `navigator.locks` cross-tab lock, single-flight `restoreSession` refresh, sign in/up/out | `lib/api.ts` (client, CSRF, refresh) + `features/auth/api.ts` (signIn, register, signOut) | n/a | T-W1.01 | Move, keep logic |
| `AuthPage.tsx` (128) | Login and register form on one page; signed-in card with "Manage activities" link | `features/auth/components/{LoginForm,SignupForm}` | `/login`, `/signup` | T-W1.01 move; T-W1.03 strings; T-W1.05 verify; T-W1.07 QR | Move, split, restyle; signed-in card replaced by AppShell (T-W1.04) |
| `styles.css` (97) | Tailwind import + auth page CSS, 17 raw hex | `styles/globals.css`; colours to `styles/tokens.css` | n/a | T-W1.02 | Replace with tokens |
| `organiser/OrganiserPage.tsx` (178) | Own `QueryClient`; role gate (signed out, not organiser); "Your activities" infinite list; editor, roster, attendance side panel | Gate -> `app/guards.tsx`; list -> Profile/History "Hosting" | `/organiser` kept reachable inside the shell until `/a/:slug/manage` exists | T-W1.01 (QueryClient to providers), T-W1.04 (reachable), T-W3.03 (retire), T-W6.04 (Hosting list) | Move, then retire |
| `organiser/activities.ts` (74) | API calls: list (mine), get, create, edit, publish/cancel, roster, attendance list/verify; retry once on 401 | `features/activities/api.ts`, roster -> `features/rsvp/api.ts`, attendance -> `features/activities/api.ts` (manage) | n/a | T-W1.01 | Move; base URL from `lib/api.ts` (it reads `window.location.origin` today, breaks web AGENTS rule 15); keys to `[feature, entity, params]` |
| `organiser/ActivityEditor.tsx` (222) | Create draft / edit / publish / cancel form; stale-version recovery; hard-coded 3 category UUIDs; venue lat/long + map | `features/activities/components/CreateActivityDialog` | `/create`, `/a/:slug/edit` | T-W3.01 (create), T-W3.03 (edit) | Rewrite form to WA §10 fields; keep stale-version flow; categories from `GET /categories` (T-W0.03) |
| `organiser/ActivityRoster.tsx` (41) | Roster list with offer expiry, load more, refresh | `features/rsvp/components/Roster` | `/a/:slug/manage` | T-W3.03 | Move, add remove participant |
| `organiser/ActivityAttendance.tsx` (89) | Verification window, per-row present/absent with correction reason, mark remaining present (`window.confirm`) | `features/activities/components/AttendancePanel` | `/a/:slug/manage` | T-W3.03 | Move; `window.confirm` -> Dialog; labels via i18n |
| `organiser/VenueMap.tsx` (52) | react-leaflet map, OSM tiles, click to pick point | none | removed | T-W3.01 | Delete with `leaflet`, `react-leaflet`, `@types/leaflet` after the area + venue fields are merged |
| `organiser/organiser.css` (90) | Console CSS, 37 raw hex | Tailwind + tokens | n/a | T-W1.02, T-W3.03 | Replace |

Shared code today:
- `frontend/shared/api-client`: generated, `createApiClient`, `fetchReadiness`. Reused as is.
- `frontend/shared/schemas/src/events/activities.ts`: hand-written WS event types, no
  `package.json`, imported by nobody. T-W1.03/T-W3.01 must create the package before zod schemas
  land there (see Q5).
- `frontend/shared/i18n`: does not exist (T-W1.03).

## 3. API inventory (§9)

### 3.1 Existing operations

All under `/api/v1` except health and WS. Auth: `require_user_id` accepts Bearer or the access
cookie; cookie writes require CSRF + Origin (`core/security.py:63`).

| Method, path | Module | Auth | vs §9.3 | Web reuse |
|---|---|---|---|---|
| GET `/auth/csrf` | auth | none | extra (T-2.03 web handshake) | `lib/api.ts` |
| POST `/auth/register` | auth | none, rate limited | match | `/signup` |
| POST `/auth/login` | auth | none, rate limited | match | `/login` |
| POST `/auth/refresh` | auth | refresh cookie or body | match | single-flight refresh |
| POST `/auth/logout` | auth | user | match | shell menu |
| GET `/users/me` | users | user | match; no username, bio, area, verified flag yet | session, guards |
| PATCH `/users/me` | users | user | match; fields `display_name`, `home_point` (Android) | onboarding extends (T-W1.06) |
| PUT `/users/me/interests` | users | user | match | onboarding (T-W1.06) |
| POST `/consents` | users | user | match | research consent (T-W8.06) |
| DELETE `/consents/{id}` | users | user | match | settings |
| POST `/devices` | users | user | match (Android) | none |
| DELETE `/devices/{id}` | users | user | match (Android) | none |
| GET `/activities` | activities | user | match; filters `category_id`, `from_at`, `until_at`, point + `radius_m`, `mine`; published future only; no anonymous, area, price, `q`, visibility | T-W2.01 extends |
| POST `/activities` | activities | organiser role | match; venue needs lat/long | T-W3.01 extends |
| GET `/activities/{id}` | activities | user | UUID only (§9.1 wants UUID or slug); full venue to any user (INV-20 gap) | T-W2.01, T-W2.06 |
| PATCH `/activities/{id}` | activities | organiser owner, `version` | match | T-W3.03 |
| POST `/activities/{id}/publish` | activities | organiser owner | match | T-W3.01 (create then publish) |
| POST `/activities/{id}/cancel` | activities | organiser owner | match | T-W3.03 |
| GET `/activities/{id}/rsvps` | rsvp | organiser owner | match | T-W3.03 roster |
| POST `/activities/{id}/rsvps` | rsvp | user, `Idempotency-Key` | match | T-W3.02 |
| POST `/rsvps/{id}/accept` | rsvp | owner, `Idempotency-Key` | match | T-W3.02 |
| POST `/rsvps/{id}/cancel` | rsvp | owner | match | T-W3.02, chat Leave (T-W4.04) |
| GET `/users/me/rsvps` | rsvp | user | match | T-W5.04 calendar, T-W6.04 |
| GET `/activities/{id}/attendance` | checkin | organiser owner | match | T-W3.03 |
| PUT `/activities/{id}/attendance` | checkin | organiser owner | match | T-W3.03, T-W8.03 |
| GET `/health/live` | health | none | match | `/status` |
| GET `/health/ready` | health | none | match | `/status` |
| WS `/ws/activities/{activity_id}` | realtime | Bearer header or access cookie | match §9.4 (kept for Android); events `activity.updated`, `activity.cancelled`, `rsvp.updated` | hub reused by `/ws/me` (T-W4.02) |

### 3.2 §9.3 endpoints not built yet

| Endpoints | Task |
|---|---|
| `/auth/verify-email`, `/auth/resend-verification`, `/auth/forgot-password`, `/auth/reset-password` | T-W1.05 |
| `GET/PATCH /users/me/settings` | T-W1.07 (table in T-W1.06) |
| `GET /regions`, `GET /categories` | T-W0.03 |
| `GET /venues?area_id=`, `POST /venues` | T-W3.01 (Q2 decided) |
| `GET /recommendations`, `POST /recommendations/events` | T-W2.02 |
| `PUT /users/me/category-prefs` | T-W2.04 |
| `{id}` accepts `public_slug` | T-W2.01 |
| `POST/DELETE /activities/{id}/invites` | T-W3.04 |
| `DELETE /activities/{id}/rsvps/{rsvp_id}` | T-W3.03 |
| `GET /share/activity/{slug}`, `POST /share/click` | T-W3.05 |
| `GET /chats`, `GET/POST /activities/{id}/messages`, `/chat/read`, `/chat/mute` | T-W4.01 |
| `POST /ws-tickets`, WS `/ws/me` | T-W4.02 |
| `GET /notifications`, `/notifications/{id}/opened`, `/notifications/read-all` | T-W5.02 |
| `PUT /rsvps/{id}/reminders` | T-W5.03 |
| `GET /activities/{id}/ics` | T-W5.04; `GET /users/me/calendar.ics` (P1) unscheduled |
| `GET /users/{username}`, `/history`, `/stats` | T-W6.01 |
| `POST/DELETE /users/me/avatar`, `/users/me/banner` | T-W6.02 |
| `GET /share/profile/{username}` | T-W6.05 |
| `/auth/mfa/*` | T-W7.01 |
| `/auth/change-password`, `/auth/change-email`, `/auth/sessions`, `/users/me/deactivate`, `DELETE /users/me` | T-W7.02 |
| `POST /rsvps/{id}/reconfirm`, `GET /activities/{id}/risk` | T-W8.02 |
| `GET /activities/{id}/checkin-token`, `POST /activities/{id}/checkins` | T-W8.03 |
| `/activities/{id}/grouping-runs`, `/grouping-runs/{id}`, `/formations/{id}/select`, `/formations/{id}/results` | T-W8.04 |
| `/research/metrics`, `/research/experiments/{id}`, `/research/exports` | T-W8.05 |

### 3.3 Error codes (§9.2)

- In code and §9.2: `AUTH_REQUIRED`, `PERMISSION_DENIED`, `VALIDATION_FAILED`, `RATE_LIMITED`,
  `ACTIVITY_NOT_FOUND`, `ACTIVITY_CANCELLED`, `ACTIVITY_FULL`, `WAITLIST_FULL`,
  `RSVP_TIME_CONFLICT`, `RSVP_INVALID_TRANSITION`, `OFFER_EXPIRED`, `CAPACITY_BELOW_CONFIRMED`,
  `STALE_ACTIVITY_VERSION`.
- In code, not in §9.2: `SERVICE_UNAVAILABLE`, `INTERNAL_ERROR`, `HTTP_<status>`,
  `CAPACITY_BELOW_OCCUPIED`, `ATTENDANCE_NOT_FOUND`, `ATTENDANCE_VERIFICATION_CLOSED`,
  `STALE_ATTENDANCE_VERSION`, `ATTENDANCE_ALREADY_RECORDED`, `DEVICE_REGISTRATION_CONFLICT`,
  `DEVICE_NOT_FOUND`. The web error map (`lib/errors.ts`, T-W1.01/T-W3.02) must cover them (Q6).
- In §9.2, not yet in code: web-track codes, each with its task (`EMAIL_NOT_VERIFIED` T-W1.05,
  `USERNAME_*` T-W1.06/T-W6.05, `HOST_CANNOT_LEAVE` and `RSVP_BLOCKED_BY_ORGANISER` T-W3.03,
  `INVITE_*` T-W3.04, `CHAT_*` T-W4.01, `MEDIA_*` T-W6.02, `MFA_*` T-W7.01, `CHECKIN_*` and
  `ALREADY_CHECKED_IN` T-W8.03, `EXPERIMENT_CONFIG_FROZEN` T-W8.01).

## 4. Data model (§6)

### 4.1 Migrations

| Revision | Creates or changes |
|---|---|
| 0001_baseline | empty |
| 0002_authentication | `users` (id, email lowercase unique, password_hash NOT NULL, display_name, account_status, timestamps), `refresh_tokens` (family, hash, expiry, revoked, replaced_by) |
| 0003_users | `users.home_point`; `user_roles` (backfill participant); `categories` (code, name, is_team_based, is_outdoor; seeds futsal, badminton, board-games); `user_interests`; `consent_records` (partial unique active version) |
| 0004_activities | `venues` (name, address, location NOT NULL, GiST); `activities` (all §6.2 core columns, CHECKs, half-open range CHECK, GiST time_range, INDEX(status, organiser_id)) |
| 0005_rsvps | `rsvps` (statuses, attendance_status default `pending`, EXCLUDE, indexes), `rsvp_status_history` |
| 0006_rsvp_transactions | `rsvp_request_receipts` (Idempotency-Key replay), `scheduled_tasks`, `outbox_events` (partial due indexes) |
| 0007_push_delivery | `device_tokens` (+ `generation`), `notifications` (`device_id` NOT NULL, channel CHECK `push`/`email`) |
| 0008_standard_reminders | `notifications.rsvp_version` + CHECK; backfill T-24h/T-2h tasks keyed `rsvp_id:kind:rsvp.version` |
| 0009_attendance | `attendance_events`, `attendance_labels` (version chain); backfill `label_finalise` tasks and cancelled labels |

Extensions (`database/init/01_extensions.sql`): `postgis`, `btree_gist`. Missing vs §6:
`pg_stat_statements`; `pg_trgm` (needed by T-W2.01 `q` search).

### 4.2 §6 tables vs repo

| §6 table | State | Missing columns or notes | Task |
|---|---|---|---|
| users | partial | `email_verified_at` | T-W1.05 (Q1 decided) |
| | | `username`, `username_changed_at`, `bio`, `home_area_id` | T-W1.06 |
| | | `avatar_media_id`, `banner_media_id` | T-W6.02 |
| | | `password_hash` nullable (Google, P2) | unscheduled |
| user_roles | done | | |
| user_interests | done | | |
| user_category_prefs | missing | | T-W2.04 |
| user_settings | missing | | T-W1.06 |
| username_history | missing | | T-W1.06 |
| consent_records | done | | |
| refresh_tokens | partial | `user_agent`, `last_used_at` (sessions list) | T-W7.02 (not named in acceptance) |
| email_tokens | missing | | T-W1.05 (Q1 decided) |
| device_tokens | done | extra `generation` | |
| user_mfa, mfa_recovery_codes | missing | | T-W7.01 |
| auth_identities | missing | P2 | unscheduled |
| media_files | missing | | T-W6.02 |
| regions | missing | | T-W0.03 |
| categories | partial | `is_pilot`, `icon`, `cover_color_key`, `sort_order`, `is_active`; 3 of 10 seeded | T-W0.03 |
| venues | partial | `area_id`, `location` nullable, `UNIQUE(area_id, lower(name))` | T-W0.03 (Q2 decided) |
| | | `maps_url` (server-built), `created_by` | T-W3.01 (Q2 decided; `created_by` to confirm in its plan) |
| activities | partial | `public_slug`, trigram INDEX(title) | T-W2.01 |
| | | `visibility`, `payment_note` | T-W3.01 |
| | | `schedule_version` | T-W0.05 (Q3 decided) |
| | | `INDEX(category_id, status)` | not named; fits T-W2.01 |
| activity_invites | missing | | T-W3.04 |
| announcements | missing | P1 | unscheduled |
| rsvps | partial | `is_organiser` | T-W3.01 |
| | | `invite_id`, `referred_by_user_id` | T-W3.04, T-W3.05 (not named in acceptance) |
| | | `attendance_status` allows `pending` (not in §6.3 label list) | note only |
| rsvp_status_history | done | | |
| attendance_events, attendance_labels | done | | |
| chat_messages, chat_user_state | missing | | T-W4.01 |
| rsvp_reminders | missing | | T-W5.03 |
| scheduled_tasks | done | `kind` has no CHECK; `user_reminder` kind added later | T-W5.03 |
| notifications | partial | channel `in_app` missing; `device_id` NOT NULL blocks email and in-app rows | T-W5.01 |
| | | extra `device_id`, `device_generation`, `rsvp_version` | |
| recommendation_requests, recommendation_impressions | missing | | T-W2.02 |
| model_versions, predictions, risk_* | missing | | T-W8.02 (T-6.x, T-7.x) |
| grouping_runs ... pair_history | missing | | T-W8.04 |
| experiments, experiment_configs, experiment_assignments | missing | | T-W8.01 (T-7.x) |
| outbox_events | done | | |
| audit_logs, reports | missing | P1 | T-W8.05 |
| share_clicks | missing | P1 | T-W3.05 |
| blocks | missing | P2 | unscheduled |
| `mv_*` views | missing | | T-W8.05 |
| (not in §6) rsvp_request_receipts | extra | implements §9.1 Idempotency-Key for join and accept | keep |

### 4.3 §10.2 idempotency keys in code

| Task | §10.2 | Code | Note |
|---|---|---|---|
| Standard reminder | `rsvp_id:kind:schedule_version` | `rsvp_id:kind:rsvp.version` (0008, `core/reminders.py`) | differs (Q3) |
| Attendance finalisation | `activity_id:label_finalise:v{label_version}` | `activity_id:label_finalise:v{activity.version}` (0009) | differs (Q3) |

Current state in detail (input to T-W0.05):

- **No `schedule_version` exists.** `activities.version` (+1 on every edit, publish, cancel) and
  `rsvps.version` (+1 on every RSVP transition and on a time change) are the only counters.
  Neither is equivalent: the first moves on any edit, the second is per RSVP.
- **Standard reminders** (`rsvp/repository.py:158-192`): key
  `{rsvp_id}:{t24_standard|t2_standard}:{rsvp.version}`; created when an RSVP becomes confirmed;
  `ON CONFLICT DO NOTHING`. Cancelled by recomputing the same keys from the current
  `rsvp.version`. On a time change `_reschedule` (`rsvp/service.py:317-367`) cancels the old keys,
  bumps `rsvp.version`, then schedules new keys. Holds `rsvp_id` and kind; **missing
  `schedule_version`**. A venue change does not reschedule.
- **Send-time stale check** (T-5.02): `notifications.rsvp_version` must be set for queued
  standard reminders (0008 CHECK).
- **Re-join reuses the RSVP row**: `join_status` allows `cancelled -> join`
  (`rsvp/state_machine.py:43`), and `UNIQUE(activity_id, user_id)` keeps the same `rsvp_id`.
  Today the key stays unique on re-join only because `rsvp.version` moved.
- **Attendance finalisation** (`checkin/repository.py:22-48`, `checkin/service.py:175-196`):
  key `{activity_id}:label_finalise:v{activity.version}`; scheduled on publish; on a time change
  all pending tasks for the activity are cancelled by `activity_id` + kind (not by key) and a new
  one is created with the new `activity.version`. Activity level, so it has no `rsvp_id`.
- Other keys, unchanged by T-W0.05: offer expiry `{rsvp_id}:offer_expiry:{rsvp.version}`,
  receipt check `{notification_id}:receipt_check`, notification send `notification-send:{id}`.

Resolved in T-W0.05 (`docs/plans/t-w0.05.md`, migration 0011): `schedule_version` was missing, so
the code changed. Reminder keys are now `{rsvp_id}:{kind}:{schedule_version}` and
`label_finalise` keys `{activity_id}:label_finalise:v{schedule_version}`, both matching §10.2.
The RSVP version for the send-time check moved to `scheduled_tasks.rsvp_version`.

## 5. R05 outbox terminal status

Checked against T-4.04 code. Result: **consistent with §6, no code change**.

- `outbox_events`: CHECK `pending|processing|published|retry_pending|failed` (0006);
  `outbox/repository.py:144` writes `published` and `published_at`.
- `scheduled_tasks`: CHECK adds `succeeded`, `cancelled` (0006); same function writes
  `succeeded` and `processed_at`.
- Expired lease -> `retry_pending` (or `failed` at max attempts) in `recover_expired`, as §7.5.
- Only gap: §7.5 names one success state `succeeded` for both tables. Suggest a one-line
  wording fix in §7.5 ("`published` for `outbox_events`") at the next design revision (Q7).

## 6. Web auth readiness (WA §6)

| WA §6 item | State |
|---|---|
| httpOnly access and refresh cookies (`__Host-`), SameSite lax | done (`core/web_session.py`) |
| CSRF header on writes, Origin check | done (signed double submit bound to refresh token; `WEB_ORIGIN`) |
| Single-flight refresh on 401 | done in `session.ts` (+ cross-tab `navigator.locks`); only `organiser/activities.ts` retries; move to `lib/api.ts` (T-W1.01) |
| Redirect to `/login?next=` | missing (T-W1.04 guards) |
| `EMAIL_NOT_VERIFIED` -> `/verify-email` | missing (T-W1.05) |
| `MFA_REQUIRED` step | missing (T-W7.01) |
| `RequireAuth`, `RequireRole` guards | inline in `OrganiserGate`; extract (T-W1.04); admin/researcher roles exist in `user_roles` |
| Organiser role grant | no API grants it; T-W3.01 auto-grant |
| SQLAdmin at `/sqladmin/` (ADR 0010) | SQLAdmin is not installed; nothing to move |

## 7. Web toolchain baseline (WA §2, for T-W0.04)

- Present: React 19.2.3, Vite 7, TypeScript 6.0, Tailwind v4 (`@tailwindcss/vite`),
  TanStack Query 5.90.2, `@gatherx/api-client`.
- To remove in T-W3.01: `leaflet`, `react-leaflet`, `@types/leaflet` (break "no map library").
- Missing (pre-approved): React Router, shadcn/Radix, lucide-react, sonner, Zustand,
  React Hook Form, zod, FullCalendar (daygrid, timegrid, interaction), react-day-picker, dnd-kit,
  ECharts, react-virtuoso, date-fns + @date-fns/tz, i18next + react-i18next, qrcode.react,
  react-easy-crop, @fontsource (Inter, Space Grotesk, Noto Sans SC); Vitest, Testing Library, MSW,
  Playwright, axe-core, ESLint, Prettier.
- Scripts: only `dev`, `build`, `typecheck`; missing `test`, `lint`, `e2e`.
- Vite proxy: `/health`, `/api/v1`, `/ws/activities`; web AGENTS expects `/ws` (incl. `/ws/me`),
  `/a`, `/u`, `/media` as well.
- CI (`.github/workflows/ci.yml`): integration tests on, migrate, test, gen-client diff, lint,
  `pnpm --filter web build`, mobile `expo config`. No web test/lint/e2e job yet (T-W0.04).
- Invariant tests by name present: INV-01 to 05, 07, 08, 11, 15, 16, 17. Without a named test
  today: INV-06, INV-18 (features exist); others belong to unbuilt features.

## 8. Reuse map per task

| Task | Reuses |
|---|---|
| T-W0.03 | `categories` (0003) and `Category` model in `activities/models.py`, `venues` (0004); interest validation in `users/service.py` |
| T-W0.04 | `frontend/web/package.json`, `vite.config.ts`, CI web build step |
| T-W1.01 | all 11 web files (§2) |
| T-W1.04 | `OrganiserGate` role checks, `restoreSession` |
| T-W1.05 | auth module, `web_session.py`, outbox dispatcher, `register` flow |
| T-W1.06 | users module (`PATCH /users/me`, interests), `user_roles` |
| T-W2.01 | `activities` repository search, `ActivitySearch`, `GET /activities/{id}` |
| T-W2.06 | `GET /activities/{id}`, `VenueView` |
| T-W3.01 | `POST /activities` + publish, `ActivityEditor` stale-version flow, `_require_organiser` |
| T-W3.02 | rsvp router/service/state machine, `rsvp_request_receipts` |
| T-W3.03 | `ActivityRoster`, `ActivityAttendance`, `ActivityEditor` edit/cancel, checkin module |
| T-W4.02 | `realtime/` hub, `integrations/realtime.py`, cookie handshake in `realtime/router.py` |
| T-W4.03 | outbox events |
| T-W5.01 | notifications module, `notifications` table (needs channel and `device_id` change) |
| T-W5.03 | `core/reminders.py`, `scheduled_tasks` |
| T-W5.04 | `GET /users/me/rsvps` |
| T-W8.03 | checkin module, attendance labels (T-5.04) |

## 9. Open questions (owner decision; none blocks T-W0.03)

Decided 2026-12-10 (owner), applied to `web-roadmap.md`:

- Q1: `email_tokens` and `users.email_verified_at` belong to T-W1.05 (backfill existing users to
  `created_at`); removed from T-W1.06.
- Q2: T-W0.03 adds `venues.area_id` (nearest-centroid backfill, then `NOT NULL`), nullable
  `location`, `UNIQUE(area_id, lower(name))`. T-W3.01 adds `GET /venues?area_id=`, `POST /venues`
  and server-built `maps_url` for members and host only (INV-20).
- Q3: new task T-W0.05 Backend alignment before W1 (`schedule_version`, keys, tests).

Q4 to Q7 stay open.

1. **Q1 email verification schema.** T-W1.05 needs `email_tokens` and `users.email_verified_at`,
   but the roadmap lists `email_verified_at` under T-W1.06 and `email_tokens` nowhere. Proposal:
   T-W1.05 owns both in its migration.
2. **Q2 venues.** §9.3 `GET /venues?area_id=`, `POST /venues` and §6.2 `created_by`, `maps_url`,
   `UNIQUE(area_id, lower(name))` have no task. Proposal: add to T-W3.01 (area + venue fields).
3. **Q3 schedule_version and keys.** `activities.schedule_version` has no task, and two
   idempotency keys differ from §10.2 (§4.3). Proposal: T-W5.03 adds `schedule_version` and
   moves user reminders to it; existing standard keys stay (Android path) unless the owner
   wants an ADR to change §10.2 or the code.
4. **Q4 `/status`.** Not in WA §4. Keep as an internal public route or drop in T-W1.01?
5. **Q5 `shared/schemas`.** Hand-written WS types without a package. Turn it into a workspace
   package in T-W1.03, or move WS types next to `docs/api/websocket.md`?
6. **Q6 extra error codes.** Ten codes in code are not in §9.2 (§3.3). Add them to §9.2 in the next
   design revision, or map them only in `lib/errors.ts`?
7. **Q7 §7.5 wording** (R05): approve the one-line clarification at the next design revision.

## 10. Checklist

- [x] Web routes and components with new route (WA §4)
- [x] Existing endpoints (27 + WS) and migrations (0001 to 0009)
- [x] Gaps vs §6 and §9, with owning task
- [x] R05 checked
- [x] OpenAPI and client drift checked (none)
- [x] PLAN.md updated
