# GatherX System Design

- Location in repo: `docs/architecture/system_design.md`
- Version: 2.1 (V2.0 review + corrections)
- Status: **Frozen**, except items marked `PENDING D-xx` (see PLAN.md Open decisions)
- Change policy: no edits without a new ADR in `docs/adr/`. Bump the version on every change.
- Agents: read only the sections your task references. Invariants (`INV-xx`) are in §8.

---

## 1. Scope

### 1.1 Product

| Client | Users | Purpose |
|---|---|---|
| Android app (Expo) | Participants | Discover, RSVP, waitlist, chat, check-in, notifications, teams |
| Web console (React) | Organisers, researchers, admins | Manage activities, attendance, grouping, results, research dashboard, moderation |

Categories at launch: futsal, badminton, board games.

### 1.2 Research questions

- **RQ1** Recommendation: does weighted ranking with MMR diversification beat baselines?
- **RQ2** Attendance: does a risk-based intervention policy reduce no-shows compared with standard reminders?
- **RQ3** Team formation: does a GA produce fairer teams than random and snake draft, and how close is it to CP-SAT?

### 1.3 Non-goals

iOS, app store release, payments, microservices, Kubernetes, Kafka, GraphQL, vector databases,
deep learning recommenders, learning-to-rank, uplift modeling, MLOps platforms, async SQLAlchemy.

---

## 2. Principles

### 2.1 Architecture principles

1. **PostgreSQL is the source of truth.** Redis never holds the only copy of business state.
2. **Feature-first modules.** Each module owns its data, rules and public service interface.
3. **Transaction-first.** RSVP, waitlist, cancellation, skill updates have explicit transaction boundaries.
4. **Idempotency-first.** Every retryable operation tolerates duplicate execution.
5. **API-first.** The OpenAPI document generated from FastAPI is the HTTP contract.
6. **Reproducible research.** Every experimental decision stores version, input, time and outcome.
7. **Progressive complexity.** Add infrastructure only when a measured problem requires it.

### 2.2 Engineering strategy

Vertical slices: each phase delivers one flow from UI to API to database to tests.
Correctness-critical logic is test-driven (concurrency, state machines, algorithms).

### 2.3 Architecture decision records

```
0001-modular-monolith           0006-capacity-safe-waitlist
0002-feature-first-structure    0007-independent-experiments
0003-postgresql-source-of-truth 0008-model-version-freeze
0004-synchronous-sqlalchemy     0009-single-server-deployment
0005-transactional-outbox
```

---

## 3. Architecture overview

```
 [Android App: Expo RN]              [Web Console: React + Vite]
        |  HTTPS + WSS                        |  HTTPS + WSS
        +-------------------+-----------------+
                            v
  +----------------------------------------------------------+
  | Nginx: TLS, HSTS, limit_req, X-Request-ID, WS upgrade,    |
  |        static web files, APK download                    |
  +------+-------------------------------------+-------------+
         | /api/v1  /ws  /admin                | /  (static)
         v
  +----------------------------------------------------------+
  | FastAPI modular monolith (Uvicorn)                       |
  +------+--------------------------+------------------------+
         |                          |
  +------v--------+        +--------v------------------+
  | PostgreSQL 16 |        | Redis 7 (noeviction)      |
  | + PostGIS     |        | broker, pub/sub,          |
  | + btree_gist  |        | rate limit, small TTL cache|
  +------^--------+        +--------^------------------+
         |                          |
  +------+--------------------------+------------------------+
  | Celery workers (queues: default, notifications, compute)  |
  | Celery Beat (exactly one instance)                        |
  +---------------------------+-------------------------------+
                              v
  External: Expo Push -> FCM, SMTP, Open-Meteo, Maps deep links

  Offline (laptop): research/ simulation, pipelines, benchmarks, model training
```

---

## 4. Technology stack

Pin exact versions when Phase 1 starts. Lock files: `uv.lock`, `pnpm-lock.yaml`.

| Layer | Choice |
|---|---|
| Mobile | Expo, React Native, TypeScript, Expo Router, NativeWind, expo-notifications, expo-location, expo-camera, expo-secure-store |
| Web | React, Vite, TypeScript, React Router, Tailwind CSS, shadcn/ui, ECharts, react-leaflet |
| Frontend shared | pnpm workspaces, TanStack Query, Zustand, React Hook Form + zod (forms only), openapi-typescript + openapi-fetch |
| Backend | Python 3.14, FastAPI, Uvicorn, Pydantic v2, pydantic-settings, SQLAlchemy 2.0 sync, psycopg 3, GeoAlchemy2, Alembic, PyJWT, pwdlib (Argon2id), HTTPX, structlog, SQLAdmin |
| Async | Celery, Celery Beat, Redis 7 |
| Data | PostgreSQL 16, PostGIS, btree_gist, pg_stat_statements |
| ML / research | NumPy, pandas, scikit-learn, LightGBM, CatBoost, SHAP, openskill, OR-Tools CP-SAT, pymoo (optional), SciPy, statsmodels, joblib, Hypothesis, Jupyter |
| Ops | Nginx, Docker Compose, Let's Encrypt, GitHub Actions, Sentry, external uptime monitor |
| Quality | Ruff, mypy, ESLint, Prettier, tsc, pytest, Vitest, jest-expo, Playwright, Maestro |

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
| auth | credentials, tokens, sessions |
| users | profile, roles, interests, consent, devices |
| activities | categories, venues, activities, announcements |
| rsvp | registrations, capacity, waitlist, offers |
| checkin | check-in evidence, attendance labels, verification |
| chat | messages, room authorisation |
| notifications | scheduling, delivery, receipts |
| recommend | candidates, ranking, requests, impressions |
| prediction | features, predictions, model versions, risk and intervention |
| grouping | grouping runs, formations, selection |
| skill | match results, ratings, rating history, pair history |
| experiment | experiments, configs, assignments, freezing |
| analytics | read-only projections and research exports |
| admin | reports, blocks, audit, SQLAdmin |

### 5.3 Dependency rules

```
activities -> users
rsvp       -> activities
checkin    -> rsvp
chat       -> activities, rsvp
recommend  -> users, activities, rsvp, experiment
prediction -> rsvp, checkin (labels), experiment
grouping   -> rsvp, skill, experiment
skill      -> grouping (finalised results)
analytics  -> read-only views across modules
```

- No cycles. Reverse-direction effects go through outbox events.
- `ml/` depends on nothing in the app. The app calls `ml/` with plain data.
- `integrations/` is the only place that performs external network I/O.
- Worker tasks call services; they never reimplement business logic.

### 5.4 Transactions and I/O

- One transaction per use case, opened by the service.
- No external network call inside a transaction (INV-06).
- Sync DB access only from sync code. Async handlers use `run_in_threadpool`.

---

## 6. Data model

Conventions: UUID primary keys; `created_at`/`updated_at` as `timestamptz` UTC;
enums as PostgreSQL enums or CHECK constraints; FKs `NOT NULL` unless stated.
Phase markers: **P0** core, **P1** after core, **P2** stretch.

Extensions: `postgis`, `btree_gist`, `pg_stat_statements`
(requires `shared_preload_libraries = 'pg_stat_statements'`).

### 6.1 Identity (P0)

```
users              id, email (stored lowercase, UNIQUE), password_hash, display_name,
                   home_point geography(Point,4326) NULL  -- rounded to ~1 km
                   account_status, created_at, updated_at
user_roles         user_id, role (participant|organiser|researcher|admin)   PK(user_id, role)
user_interests     user_id, category_id, self_skill CHECK 1..5             PK(user_id, category_id)
consent_records    id, user_id, consent_type (terms|research), consent_version,
                   granted_at, withdrawn_at NULL
refresh_tokens     id, user_id, family_id, token_hash UNIQUE, expires_at,
                   revoked_at NULL, replaced_by_id NULL
device_tokens      id, user_id, expo_token UNIQUE, push_capable, last_seen_at, revoked_at NULL
```

### 6.2 Activities (P0, announcements P1)

```
categories         id, code UNIQUE, name, is_team_based, is_outdoor
venues             id, name, address, location geography(Point,4326)       GiST(location)
activities         id, organiser_id, category_id, venue_id, title, description,
                   time_range tstzrange, min_players, max_players, waitlist_capacity,
                   fee_minor_units int, currency char(3) DEFAULT 'MYR',
                   skill_min, skill_max, status (draft|published|cancelled|completed),
                   version int, created_at, updated_at, cancelled_at NULL
                   CHECK min_players > 0; CHECK max_players >= min_players;
                   CHECK fee_minor_units >= 0; CHECK waitlist_capacity >= 0;
                   CHECK NOT isempty(time_range); CHECK skill_min <= skill_max
                   GiST(time_range); INDEX(status, organiser_id)
announcements      id, activity_id, author_id, body, created_at              (P1)
```

### 6.3 Participation and attendance (P0)

```
rsvps              id, activity_id, user_id,
                   status (waitlisted|offered|confirmed|cancelled|expired|withdrawn),
                   attendance_status  -- cache of latest label, written in same tx (INV-11)
                   time_range tstzrange  -- copied from activity, updated in same tx
                   queued_at, confirmed_at, offer_expires_at, cancelled_at,
                   cancellation_reason, version
                   UNIQUE(activity_id, user_id)
                   EXCLUDE USING gist (user_id WITH =, time_range WITH &&)
                     WHERE (status IN ('confirmed','offered'))
                   INDEX(activity_id, status, queued_at); INDEX(user_id, status)
rsvp_status_history id, rsvp_id, from_status, to_status, reason, actor_id NULL, created_at
attendance_events  id, rsvp_id, event_type (checkin_qr|checkin_gps|verified_present|
                   verified_absent|correction), distance_m NULL, accuracy_m NULL,
                   actor_id NULL, correction_reason NULL, recorded_at
attendance_labels  id, rsvp_id, label (attended|no_show|unknown|excused|not_applicable),
                   label_version, source (checkin|organiser|timeout|system),
                   verified_by NULL, verified_at NULL, supersedes_id NULL, created_at
                   UNIQUE(rsvp_id, label_version)
```

`attendance_labels` is authoritative; `rsvps.attendance_status` is a cache.

### 6.4 Communication (chat P1, others P0)

```
chat_messages      id, activity_id, user_id, client_message_id uuid,
                   body (<= 1000 chars), created_at, deleted_at NULL
                   UNIQUE(user_id, client_message_id); INDEX(activity_id, created_at, id)
scheduled_tasks    id, kind (t24_standard|t2_standard|t24_risk_assessment|t2_targeted|
                   offer_expiry|label_finalise|receipt_check),
                   activity_id, rsvp_id NULL, due_at,
                   status (pending|processing|succeeded|retry_pending|failed|cancelled),
                   idempotency_key UNIQUE, attempts, next_attempt_at NULL,
                   locked_until NULL, last_error NULL, processed_at NULL
                   partial INDEX(coalesce(next_attempt_at, due_at))
                     WHERE status IN ('pending','retry_pending')
notifications      id, user_id, activity_id, rsvp_id NULL, kind,
                   channel (push|email), idempotency_key UNIQUE,
                   status (queued|submitted|provider_accepted|failed|cancelled),
                   attempts, provider_ticket_id NULL, receipt_status NULL, last_error NULL,
                   created_at, submitted_at NULL, receipt_at NULL, opened_at NULL
```

### 6.5 Recommendation (P0)

```
recommendation_requests    id, request_id, user_id, ranker_version, config_version,
                           experiment_assignment_id NULL, candidate_count, generated_at
recommendation_impressions id, recommendation_request_id, activity_id, position,
                           relevance_score, final_score, interleave_team NULL,
                           served_at, viewed_at NULL, clicked_at NULL, joined_at NULL
                           UNIQUE(recommendation_request_id, activity_id)
```

### 6.6 Prediction and intervention (P0)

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
                   action (none|reconfirmation_requested|organiser_alerted|
                   standby_notice|targeted_reminder), decision_reason
risk_intervention_predictions  risk_intervention_id, prediction_id   PK(both)
```

### 6.7 Grouping and skill (P0, skill tables P1)

```
grouping_runs      id, activity_id, method (random|snake|ga|cpsat|local_search),
                   algorithm_version, experiment_assignment_id NULL,
                   input_snapshot jsonb, parameters jsonb, seed, evaluation_budget NULL,
                   time_budget_ms NULL, status (queued|running|succeeded|failed),
                   runtime_ms NULL, error NULL, created_at, finished_at NULL
team_formations    id, grouping_run_id, activity_id, team_sizes int[],
                   objective_value, balance_b_norm, repeat_r_norm,
                   predicted_win_prob NULL, selected_at NULL
                   partial UNIQUE(activity_id) WHERE selected_at IS NOT NULL
team_members       formation_id, team_no, user_id   UNIQUE(formation_id, user_id)
match_results      id, formation_id, team_no, score NULL, rank NULL, result_version,
                   recorded_by, finalised_at NULL
                   UNIQUE(formation_id, team_no, result_version)
skill_ratings      user_id, category_id, mu, sigma CHECK > 0, games_played, updated_at
                   PK(user_id, category_id)
skill_rating_history id, user_id, category_id, formation_id, result_version,
                   old_mu, old_sigma, new_mu, new_sigma, algorithm_version, created_at
                   UNIQUE(formation_id, result_version, user_id)
pair_history       user_a, user_b, category_id, times_together, last_at
                   PK(user_a, user_b, category_id); CHECK user_a < user_b
```

### 6.8 Experiments (P0)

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

### 6.9 Infrastructure and moderation

```
outbox_events      id, event_type, event_version, aggregate_type, aggregate_id,
                   payload jsonb, correlation_id, idempotency_key UNIQUE,
                   status (pending|processing|published|retry_pending|failed),
                   attempts, available_at, locked_until NULL, published_at NULL,
                   last_error NULL, created_at                                  (P0)
                   partial INDEX(available_at) WHERE status IN ('pending','retry_pending')
audit_logs         id, actor_id, action, entity_type, entity_id, request_id,
                   metadata jsonb, created_at                                   (P1)
reports            id, reporter_id, target_type, target_id, reason, status, created_at  (P1)
blocks             blocker_id, blocked_id, created_at   PK(both)               (P2)
```

### 6.10 Analytics projections

Materialized views refreshed hourly by a worker: `mv_noshow_by_arm`,
`mv_calibration_bins`, `mv_recommendation_metrics`, `mv_grouping_metrics`.
The research dashboard reads only these views.

---

## 7. State machines

### 7.1 Activity

```
draft -> published -> completed      (after end + label finalisation)
draft | published -> cancelled       (all RSVPs -> withdrawn, labels -> not_applicable,
                                      pending scheduled_tasks -> cancelled)
```

"Full" is computed, never stored as a status.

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
  3. validate user eligibility (roles, blocks, skill range)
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

### 7.3 Attendance label  `PENDING D-02`

```
pending -> attended | no_show | unknown | excused | not_applicable   (versioned)
```

| Evidence | Label | Source |
|---|---|---|
| Valid QR or GPS check-in | attended | checkin |
| Organiser verification within 24 h after end | attended / no_show | organiser |
| No check-in and no verification after 24 h | unknown | timeout |
| Pre-defined exemption (e.g. organiser excused) | excused | organiser |
| Activity cancelled | not_applicable | system |

Organiser verification screen: checked-in participants are locked as present; every
participant without check-in must be resolved explicitly (present or absent). A bulk
"mark remaining present" action is allowed and recorded in `attendance_events`.
Corrections create a new label version with `supersedes_id`; nothing is overwritten.

### 7.4 Grouping run

```
queued -> running -> succeeded | failed
succeeded formation -> selected by organiser (one selected formation per activity)
```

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
| INV-09 | A skill update is applied at most once per (formation, result_version, user) |
| INV-10 | A prediction uses only data with timestamp <= `feature_cutoff_at` |
| INV-11 | `attendance_labels` is authoritative; `unknown` is never a negative training example |
| INV-12 | A frozen experiment config is immutable; each unit has exactly one stable assignment per experiment |
| INV-13 | Control-arm activities expose no risk information; no UI shows an individual `p_attend` |
| INV-14 | Every grouping output assigns each participant exactly once and matches the team size vector |
| INV-15 | All timestamps are UTC `timestamptz`; ranges are half-open `[start, end)` |
| INV-16 | Logs, Sentry and exports never contain tokens, passwords or precise coordinates |
| INV-17 | Losing Redis loses no business data |
| INV-18 | Money is stored as integer minor units |

---

## 9. API contract

### 9.1 Conventions

- Prefix `/api/v1/`. JSON only. OpenAPI snapshot committed at `docs/api/openapi.json`.
- Auth: mobile `Authorization: Bearer`; web httpOnly cookie + CSRF token + Origin check.
- Lists: keyset pagination `?cursor=<opaque>&limit=20` (max 100), response has `next_cursor`.
- Clients send `Idempotency-Key` on RSVP creation and accept; chat uses `client_message_id`.
- Long jobs (grouping, exports) return `202 Accepted` with a task id; poll or wait for WebSocket.
- Optimistic concurrency on activity edits: request carries `version`; mismatch returns `STALE_ACTIVITY_VERSION`.

### 9.2 Error envelope

```json
{ "error": { "code": "RSVP_TIME_CONFLICT", "message": "...", "request_id": "req_...", "details": {} } }
```

Codes: `AUTH_REQUIRED`, `PERMISSION_DENIED`, `VALIDATION_FAILED`, `RATE_LIMITED`,
`ACTIVITY_NOT_FOUND`, `ACTIVITY_CANCELLED`, `ACTIVITY_FULL`, `WAITLIST_FULL`,
`RSVP_TIME_CONFLICT`, `RSVP_INVALID_TRANSITION`, `OFFER_EXPIRED`, `CAPACITY_BELOW_CONFIRMED`,
`CHECKIN_OUTSIDE_WINDOW`, `CHECKIN_TOKEN_INVALID`, `ALREADY_CHECKED_IN`,
`STALE_ACTIVITY_VERSION`, `EXPERIMENT_CONFIG_FROZEN`.

### 9.3 Endpoints

```
POST   /auth/register | /auth/login | /auth/refresh | /auth/logout
GET    /users/me                        PATCH /users/me
PUT    /users/me/interests              POST  /consents     DELETE /consents/{id}
POST   /devices                         DELETE /devices/{id}
GET    /activities                      POST  /activities
GET    /activities/{id}                 PATCH /activities/{id}
POST   /activities/{id}/publish         POST  /activities/{id}/cancel
GET    /recommendations                 POST  /recommendations/events
POST   /activities/{id}/rsvps           GET   /activities/{id}/rsvps        (organiser)
GET    /users/me/rsvps
POST   /rsvps/{id}/accept | /rsvps/{id}/cancel | /rsvps/{id}/reconfirm
GET    /activities/{id}/checkin-token   (organiser)
POST   /activities/{id}/checkins
GET    /activities/{id}/attendance      PUT   /activities/{id}/attendance    (organiser verification)
GET    /activities/{id}/messages        POST  /activities/{id}/messages
POST   /notifications/{id}/opened
POST   /activities/{id}/grouping-runs   GET   /grouping-runs/{id}
POST   /formations/{id}/select          POST  /formations/{id}/results
GET    /activities/{id}/risk            (organiser, treatment arm only, aggregate only)
GET    /research/metrics                GET   /research/experiments/{id}
POST   /research/exports                (researcher, pseudonymised, audited)
GET    /health/live                     GET   /health/ready
```

### 9.4 WebSocket

- Endpoint `/ws/activities/{activity_id}`. Authenticate at handshake; check membership
  (confirmed/offered RSVP or organiser) on connect.
- Envelope:

```json
{ "event_id": "evt_...", "event_type": "grouping.completed", "event_version": 1,
  "activity_id": "act_...", "occurred_at": "2026-12-02T12:00:00Z", "payload": {} }
```

- Events: `chat.message_created`, `rsvp.updated`, `activity.updated`, `activity.cancelled`,
  `grouping.completed`, `grouping.failed`, `announcement.created`.
- Delivery: messages persisted in PostgreSQL, broadcast via Redis pub/sub.
  Pub/sub has no replay, so clients refetch state and missed messages via REST after reconnect.
- Event schemas are versioned in `docs/api/websocket.md` and `frontend/shared/schemas/src/events/`.

---

## 10. Background processing

### 10.1 Outbox

Business transactions insert `outbox_events` in the same transaction. A Beat-triggered
dispatcher claims due events (lease standard, §7.5) and calls the consumer
(notification send, WebSocket broadcast, skill update, grouping job). If Redis is down,
events stay in PostgreSQL and are retried later (INV-17).

### 10.2 Idempotency keys

| Task | Key |
|---|---|
| Reminder | `rsvp_id:kind:schedule_version` |
| Risk assessment | `activity_id:t24:config_version` |
| Attendance finalisation | `activity_id:label_finalise:v{label_version}` |
| Skill update | `formation_id:result_version:user_id` |
| Grouping | `grouping_run_id` |
| Recommendation event | `impression_id:event_type` |
| Experiment assignment | `experiment_id:unit_id` |
| Outbox consumer | `consumer_name:event_id` |

External push can still duplicate on rare network failures; this is accepted and logged.

### 10.3 Queues and schedules

| Queue | Work |
|---|---|
| notifications | push, email, receipts (time-sensitive) |
| compute | GA, CP-SAT, batch prediction, MV refresh |
| default | outbox dispatch, label finalisation, misc |

| Schedule | Frequency |
|---|---|
| Outbox dispatcher | every 1 min |
| scheduled_tasks dispatcher | every 1 min |
| Push receipt check | every 15 min |
| Scheduled predictions (activities starting within 72 h) | every 6 h |
| Materialized view refresh | hourly |

Celery Beat runs exactly one instance. Compute tasks have time limits so they never starve notifications.

### 10.4 Redis

`maxmemory-policy noeviction`, AOF on. Cache keys always have a TTL. If cache pressure appears,
split cache into a separate Redis instance rather than changing the eviction policy.

---

## 11. RQ1 Recommendation

### 11.1 Pipeline

1. **Candidates (SQL):** published, not started, within user radius (`ST_DWithin`),
   no time overlap with user's confirmed/offered RSVPs, skill in range, seat or waitlist available,
   not already joined, not blocked.
2. **Relevance:** `Rel = 0.30 I + 0.20 S + 0.20 D + 0.15 T + 0.10 F + 0.05 U`
   (interest, skill fit, distance decay, time preference, social, urgency), each normalised to [0, 1].
   Missing signals for cold-start users: renormalise the remaining weights, never score as 0.
3. **MMR re-rank:** `MMR(a) = λ Rel(a) - (1 - λ) max_{b in S} Sim(a, b)`, λ = 0.70, greedy until K.
   `Sim(a, b) = 0.6 [same category] + 0.2 [same venue] + 0.2 [start times within 3 h]`.
4. Top-K (K = 10), write `recommendation_requests` and `recommendation_impressions`.

Weights, λ and Sim are tuned only before the freeze (pre-pilot); frozen in `experiment_configs`.

### 11.2 Instrumentation

`served_at` (returned) -> `viewed_at` (card >= 50% visible for >= 1 s, reported by client)
-> `clicked_at` -> `joined_at` (RSVP within 24 h attributed to the latest impression).

### 11.3 Evaluation

| Method | Role |
|---|---|
| Chronological | Baseline A |
| Popularity | Baseline B |
| Weighted ranking (no MMR) | Ablation |
| Weighted ranking + MMR | Proposed |
| Content-based | Optional baseline (P2) |

Metrics: Precision@K, NDCG@K, intra-list diversity, category coverage, join-through rate,
team-draft interleaving win rate (P1). Synthetic data shows algorithm behaviour only, not user satisfaction.

---

## 12. RQ2 Prediction, risk and intervention

### 12.1 Model pipeline

```
historical data -> point-in-time features -> temporal train/validation/test split
-> LR | LightGBM | CatBoost -> calibration (Platt if small, isotonic if large)
-> model selection on validation only -> versioned artifact (sha256) -> frozen deployment
-> prospective evaluation
```

Model selection is decided by results; LightGBM is not assumed to win.

### 12.2 Features (separate definitions for T-24h and T-2h)

Historical behaviour (attended, no-shows, reliability as of cutoff), booking behaviour
(lead time, past cancellation rate), activity (category, time, size, fee), geography (distance),
temporal (weekday, hour), notifications sent before cutoff, weather forecast available at cutoff.

Forbidden: future check-ins, actual weather, notifications opened after cutoff,
reliability recomputed after the fact, statistics computed on the full pilot dataset.

### 12.3 Bayesian reliability

`R_u = (attended + 8) / (attended + no_shows + 10)`: posterior mean of a Beta(8, 2) prior
(assumed prior mean 0.8, strength 10). The prior is a design assumption, fixed during the formal pilot.
Only verified labels count; `unknown` is excluded. Never shown publicly, never used alone to block users.

### 12.4 Evaluation

Brier score, log loss, calibration curve, ROC-AUC, PR-AUC, ECE, threshold metrics, SHAP (P1).
The primary metric is fixed before the pilot (D-06).

### 12.5 Cold start

| Stage | Policy |
|---|---|
| Development | Kaggle for pipeline validation only; synthetic data for algorithms |
| Pre-pilot | Bayesian reliability baseline; collect real data |
| Model preparation | train and calibrate on real data if sufficient |
| Formal pilot | freeze chosen model or baseline policy |
| Post-pilot | independent evaluation, retraining, thesis analysis |

If real data is insufficient, the pilot evaluates the baseline risk policy and makes no claim about LightGBM online.

### 12.6 Risk engine

`E[X] = Σ p_i`; `Risk = P(X < m)`, m = `min_players`.
Poisson-binomial DP: `dp_i(k) = dp_{i-1}(k)(1 - p_i) + dp_{i-1}(k - 1) p_i`, O(N²) time, O(N) space.
Assumes conditional independence of attendance; this limitation is reported.

### 12.7 Intervention policy

| Time | Control | Treatment |
|---|---|---|
| T-24h | standard reminder | standard reminder + risk assessment |
| High risk (Risk > 0.25) | nothing extra | reconfirmation request to participants with p < 0.70; aggregate alert to organiser; optional standby notice to waitlist (not a seat offer) |
| Seat released | normal waitlist promotion | normal waitlist promotion |
| T-2h | standard reminder | standard reminder + targeted message to p < 0.70 |
| End | attendance verification | same |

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

---

## 13. RQ3 Team formation and skill

### 13.1 Problem

Given N participants, K teams, ratings μ, pair history and a team size vector,
minimise `F = α B_norm + β R_norm`, α + β = 1 (default α = 0.70, β = 0.30).

- Team size vector: `N mod K` teams get `floor(N/K) + 1`, the rest `floor(N/K)`.
- `B_norm = (max team mean μ - min team mean μ) / (max μ - min μ over participants)`, 0 if all equal.
- `R_norm = repeated within-team pairs / total within-team pairs`.

### 13.2 GA

| Component | Choice |
|---|---|
| Encoding | permutation, decoded by size vector (valid by construction) |
| Initial population | random + optional snake seed |
| Selection | tournament (size 3) |
| Crossover | order crossover, rate 0.90 |
| Mutation | cross-team swap, rate 0.15 |
| Elitism | 2 |
| Evaluation | delta evaluation after swaps |
| Termination | offline: evaluation budget; online: 2000 ms time budget |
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
  online_time_budget_ms: 2000
  offline_evaluation_budget: 16000
```

### 13.3 Benchmark

Methods: random, snake draft, GA (proposed), CP-SAT (exact for N <= 16), greedy + 2-swap (P2), NSGA-II (P2).
All use the same input, objective, constraints. CP-SAT uses an integer-scaled objective; the scale is recorded.
Report solver status (OPTIMAL / FEASIBLE); never call a FEASIBLE solution proven optimal.
Offline: fixed evaluation budget, seeds `[11, 23, 42, 71, 101]`, report median and spread.

Metrics: objective, B_norm, R_norm, runtime, gap to optimum or bound, convergence curve,
predicted win probability (two-team activities), actual score difference (pilot, exploratory).

### 13.4 OpenSkill

```
self-assessed skill -> initial μ (1..5 -> 15, 20, 25, 30, 35), σ = 8.33
-> team formation -> verified match result -> OpenSkill update -> history -> next formation
```

Ratings change from match results, never from team assignment. Result corrections create a new
`result_version` and recompute the affected category in chronological order.
Model choice (e.g. PlackettLuce) is validated per category.

---

## 14. Experiments  `PENDING D-01, D-03`

### 14.1 Structure

| Experiment | Unit | Arms | Method |
|---|---|---|---|
| E-RQ1 | recommendation request | baseline vs weighted + MMR | offline replay + team-draft interleaving (P1) |
| E-RQ2 | activity | control vs treatment (§12.7) | stratified randomisation |
| E-RQ3 | team-based activity | snake vs GA | stratified randomisation, independent of E-RQ2 |

E-RQ2 and E-RQ3 form a 2x2 factorial: assignments are independent, so both main effects are
estimated from the same activities. Teams are formed after check-in, so grouping cannot affect
same-activity attendance. RQ3's primary evidence is the offline benchmark; pilot results are exploratory.

### 14.2 Assignment

Server-side, at publish time. Stratified by category, permuted blocks of size 2 or 4.
Stored in `experiment_assignments`; stable and unique per unit (INV-12).

### 14.3 Protocol requirements

Pre-defined before the pilot: unit, eligibility, primary and secondary outcomes, exclusions,
missing-data rule, analysis method, stopping rule. Analysis is intention-to-treat with delivery
rates reported. Uncertainty is reported as effect sizes with 95% CIs, using cluster-aware methods
(GEE or cluster bootstrap) chosen by the actual cluster structure. A first-exposure robustness check is included.

### 14.4 Sample size and framing

Rough planning: control no-show 25% to treatment 15%, α = 0.05, power 0.8, 10 participants per
activity, ICC 0.05 gives about 74 activities (37 per arm). If the pilot cannot reach this, it is
reported as a **feasibility study**: feasibility, effect sizes and uncertainty, no significance claims.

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

### 15.2 Authorisation

| Permission | Participant | Organiser | Researcher | Admin |
|---|---|---|---|---|
| Discover, RSVP, check-in, chat | yes | yes | if also participant | if also participant |
| Create / manage own activity, verify attendance, run grouping | | own activities only | | |
| View research metrics | | | yes | |
| Export research data | | | yes, audited, pseudonymised | |
| Moderate users, system admin | | | | yes |

Roles are additive. Every resource check is object-level (ownership or membership).
Admin does not bypass research privacy rules.

### 15.3 Check-in

QR: signed token with activity id, issued-at, expiry (30 s), token id; backend verifies signature,
time, activity, RSVP eligibility, and blocks duplicate check-in. Rotation shortens the replay window;
it does not stop live remote forwarding.

| Parameter | Value |
|---|---|
| Max distance (GPS) | 200 m |
| Max reported accuracy | 100 m |
| Window opens / closes | T-30 min / T+30 min |
| QR rotation | 30 s |

GPS and QR are evidence, not proof; organisers verify and correct. Only distance and accuracy are stored.

### 15.4 Data handling

Home location rounded to ~1 km; no raw check-in coordinates; chat deleted 30 days after the activity;
research exports pseudonymised and access-controlled; Sentry scrubs tokens, personal data, location;
backups encrypted with retention limit; account deletion and research consent withdrawal have defined
procedures. Technical measures do not by themselves establish PDPA or ethics compliance (D-05).

---

## 16. Deployment and operations

### 16.1 Environments

Development: Docker Compose runs postgres, redis, mailpit; FastAPI, Vite and Expo run locally.
Production: one VM, `compose.prod.yaml` with nginx, api, worker, beat, postgres, redis;
pinned images, volumes, healthchecks, restart policies, resource limits.

### 16.2 Routes

```
/            web console static files (SPA fallback)
/api/v1/     FastAPI
/ws/         WebSocket (1 h read timeout)
/admin/      SQLAdmin (admin role, restricted)
/download/   signed Android APK + checksum
/health/live, /health/ready
/docs        development only
```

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

`.env.example` lists names only: `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `QR_SIGNING_KEY`,
`EXPO_ACCESS_TOKEN`, `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `SENTRY_DSN`, `DOMAIN`, `APP_ENV`.

### 16.6 Zero-cost choices

Oracle Cloud Always Free (verify ARM64 compatibility) or student credit or local server; student domain
or DuckDNS; Let's Encrypt; Expo Push + FCM; Open-Meteo; map deep links; GitHub Actions; Sentry free tier;
external free uptime monitor; local Android builds. Verify each before relying on it.

---

## 17. Testing and acceptance

| Area | Required tests |
|---|---|
| RSVP and DB | INV-01 with 100 concurrent requests; INV-02 duplicate RSVP; INV-03 overlap rejected; offer accept vs expiry race; time and capacity change |
| Workers | duplicate execution does not double-update skills (INV-09); expired lease recovered; outbox survives Redis outage (INV-17); bounded retries |
| Security | IDOR across users; non-members cannot read chat; expired QR rejected; refresh replay revokes family |
| Algorithms | INV-14 property tests; Poisson-binomial equals brute force for N <= 12; features have no future data (INV-10); assignments stable and configs frozen (INV-12); runs reproducible from seed and version |
| End-to-end | register -> RSVP -> check-in; full -> waitlist -> cancel -> promotion; create -> group -> result |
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