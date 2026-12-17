# PLAN.md

Status board for GatherX. Agents read it at session start and update it at task end.

## Rules

- One web or backend task `in_progress` at a time. Research SIDE may hold one more
  `in_progress` task. Status: `todo`, `in_progress`, `blocked`, `review`, `done`, `deferred`, `frozen`.
- Web tasks `T-Wx.yy`: scope and acceptance in `docs/plans/web-roadmap.md`; status here only.
- Other tasks `T-x.yy`: one line each below; details in their ExecPlan when linked.
- Design changes never happen here: ADR first, then `system_design.md`. `§n` = system_design section.
- ExecPlan required for `execplan: yes` tasks (AGENTS.md section 3).
- Session log keeps 10 lines; older lines go to `docs/plan_history.md`.

## Current focus

- Track: Web (ADR 0010). W0, W1 and W2 are done. T-W3.01 and T-W3.02 are done (PRs #13 and
  #14). [W3 review fixes](docs/plans/fix-review-w3.md) are in review. Categories, levels and pins
  follows this review, then T-W3.03. Each later task starts with a plan and the owner's answers.
- SIDE (research, about 30% of time): T-6.02 waits for owner approval of the dataset.
- Frozen: all Android work (`frontend/mobile/`).

## Decisions

| ID | Decision | Status |
|---|---|---|
| D-01 | RQ2 x RQ3 2x2 factorial randomisation (§14) | pending supervisor |
| D-02 | Attendance labels with `unknown` and organiser verification (§7.3) | pending supervisor |
| D-03 | Pilot framed as feasibility study; effect sizes with CIs (§14.4) | pending supervisor |
| D-04 | Hosting: Oracle Always Free vs student credit vs local server | pending |
| D-05 | Ethics approval route and timeline | pending |
| D-06 | Primary metric per RQ, fixed before pilot (§14.3) | pending |
| D-07 | Web first; Android frozen and rebuilt from the finished web (ADR 0010) | accepted 2026-12-10 |
| D-08 | Share previews hide address, payment note, participants, chat (INV-20) | default, confirm with supervisor |
| D-09 | Show-up rate visible only to the user | default, confirm with supervisor |
| D-10 | Fees are information only; no payment processing | default, confirm with supervisor |
| D-11 | Python 3.14 + uv (resolves review R01) | accepted |
| D-12 | No organiser account role or organiser UI. Every signed-in user can create and join activities; the host is a per-activity identity (the activity's creator), not an account role | accepted 2026-12-10; code in T-W3.01 |
| D-13 | Mobile `react` aligned to 19.2.9 (from 19.2.3) so web and mobile share one lockfile. The mobile freeze stays: no source changes; dependencies change only with owner approval. Lockfile checks now use react 19.2.9, react-native 0.86.3 as the baseline; `expo.install.exclude: ["react"]` keeps expo-doctor green. Principle: web first, mobile second. Mobile only has to pass typecheck, its tests and `expo export --platform android`; mobile never blocks the web; mobile dependency changes still need owner approval | accepted 2026-12-10 |
| D-15 | Attendance badges, gear checklist and group polls (ADR 0011, system_design 3.1). Badges count only host-verified attendance (total 1, 5, 10, 25, 50; per category 5, 20), awarded once by a database key through an outbox event, with an in-app notice; never read the experiment arm; on for everyone from the first pilot day, same in both arms. Hosts get in-app reminders to verify (at the end, and 4 h before the deadline if anyone is pending), same in both arms. Gear checklist: personal and shared items, members only. Polls: single choice chat messages, changeable vote until the deadline. INV-19 and INV-22 amended, INV-26 to INV-28 | accepted 2026-12-10 (owner); research conditions to confirm with the supervisor with D-01 to D-03 |
| D-14 | Monochrome palette and text wordmark: black, white and off-white. Light: off-white page, white cards and glass, black primary buttons with white text; dark mode reverses it. No accent colour; success, warning and danger stay; covers are low-saturation tints and never identify a category alone (cards show the category icon and name). The brand mark is the wordmark "GatherX", never translated; the GX mark is removed | accepted 2026-12-10; colour values await owner review on `/dev/ui` (T-W1.09) |
| D-16 | Form schemas (Q5): web forms use React Hook Form with zod schemas from `frontend/shared/schemas` (zod only, no browser APIs, reused by the Android rebuild). T-W1.06 makes it a workspace package with its first form and moves the sign-in, register, forgot-password and reset-password forms to it | accepted 2026-12-11 (owner) |
| D-17 | Module boundaries (T-W1.10): §5.3 read as layers (a module may import what its arrows reach, directly or through a lower module; no cycles, no upward imports); `core` and `outbox` are infrastructure for every package; from outside a module only `service`, `schemas`, `exceptions` (`realtime` and `worker`: `service`, `schemas`; `main`: routers too); network libraries only in `integrations`; no placeholder packages: the `badges` contract is switched on by T-W6.06 | accepted 2026-12-11 (owner) |
| D-18 | Regions module (ADR 0012, system_design 3.2): `regions` owns the regions table as read-only reference data (no maps) and imports no module; `users` and `activities` use it only through `regions.service`; bottom of `module-layers`. §5.3 now also lists `auth -> users` and `notifications -> rsvp, users` | accepted 2026-12-11 (owner) |
| D-19 | For You v0 and RQ1 logging (ADR 0014, system_design 3.4): default pins = the first 3 onboarding interests, pilot categories first, then catalogue order; 1 to 3 explicit pins. Each request stores its candidates (up to 200, total kept), point-in-time features, v0 score and rank, `ranker_version` and config hash. No runtime join attribution: `recommend` never observes RSVPs; W8 attributes joins offline from timestamps and the T-W3.02 RSVP `source`. Research consent withdrawal deletes the user's recommendation data; exports pseudonymised. No randomised exposure until decided with the supervisor | accepted 2026-12-11 (owner); randomisation pending supervisor |
| D-20 | Limited venue coordinates (ADR 0013, system_design 3.3): non-members, waitlisted and cancelled users included, get a null venue address and the venue area's centroid as numeric latitude and longitude; the host and confirmed or offered participants get the address and the venue point. Replaces the earlier "non-member coordinates are null" answer, which would break the frozen Android app | accepted 2026-12-11 (owner, option (a)) |
| D-21 | T-W2.07 hardening (ADR 0015, system_design 3.5): activity row first, then sorted RSVP user keys, with one deadlock retry. Only active research consent allows recommendation snapshots. Matching snapshots can be reused for ten minutes. Mail has its own queue on the existing worker | accepted 2026-12-13 (owner) |

## Known issues

- W3 review follow-ups still open: immediate token revocation for disabled or deleted accounts
  (T-W7.02), a single database snapshot for address visibility on venue edits (T-W3.03), and
  server-approved research consent versions (T-W8.08). The other findings are assigned in the
  web roadmap's task acceptance criteria.

- T-W3.02 leftovers, each with its task: no join sends `share_link` until T-W3.05 marks share
  links; the cancelled bar shows no reason until T-W3.03 stores one; "Open chat" joins the member
  bar in W4. The toast chunk (sonner, 10.31 kB gzip) loads lazily after the first screen.

- Venue IDs are creator-specific (T-W3.01). If research or reporting needs to group records for
  the same physical place, evaluate area plus normalized venue name; T-W3.01 does not merge them.

- Local mypy can disagree with CI because of a stale `.mypy_cache`: the old `realtime/schemas.py:49`
  error appeared only with the local cache; `mypy --no-incremental --cache-dir=nul` and CI (fresh
  runner) report no issues. CI fails on any mypy error (`make lint-backend`, plain `run:` step).
- `make` is not on PATH (Windows): use the root scripts (`pnpm check`, `pnpm lint`, `pnpm test`,
  `pnpm gen-client`; copies of the Makefile, keep both in sync) or the commands. `make test` and
  `make test-backend` set `GATHERX_RUN_INTEGRATION=1` by default (needs migrated PostgreSQL and
  Redis; `GATHERX_RUN_INTEGRATION=0` for unit tests only). Running pytest directly without it skips
  103 integration tests. CI sets `GATHERX_REQUIRE_INTEGRATION=1`: a skipped integration test fails
  the job (`tests/backend/conftest.py`). 147 backend tests pass with integration on.
- uv warns that `VIRTUAL_ENV=C:\Users\User\sklearn-env` is ignored (harmless; project uses
  `backend/.venv`). No `.gitattributes`; `core.autocrlf=true` gives LF/CRLF warnings.
  Consider `.gitattributes` in a separate normalization change to store text as LF consistently.
  Check Windows-only scripts for CRLF requirements before applying the policy. The UTF-8
  encoding gate is independent of line endings.
- Repo folder is `cp2_project-1`, not `cp2_project/` as in the AGENTS.md map.
- Device checks deferred: Android install, SecureStore, push delivery (frozen with the app).
- Android non-members (D-20, ADR 0013): the venue address is empty and directions point to the
  area centre, not the venue. Handled in the Android rebuild (A1).
- Open review items: R04 grouping/skill cycle (fixed in §5.3 v3.0), R06 research protocol
  details (T-0.05). R05 closed in T-W0.02: code matches §6 (`published` / `succeeded`); only §7.5
  wording open (Q7).
- T-W0.02 audit questions (`docs/plans/t-w0.02.md` §9) still open: Q6 10 error codes outside
  §9.2, Q7 §7.5 wording.
- Deferred from T-W0.06 (owner, 2026-12-10), each with its owning task:
  - WebSocket `/ws/activities/{id}` polls the database once per connection to re-check access
    (`realtime/router.py:72-90`, `docs/agent-audit.md` #8): fixed in **T-W4.02** (`/ws/me`). Do
    not copy the pattern before then.
  - Review every SQL string built with an f-string; move any outside input to bind parameters:
    **T-W7.05** hardening audit.
- Web: ESLint pinned to 9.39.5 (deprecated upstream) until `eslint-plugin-jsx-a11y` supports
  ESLint 10. `LEGACY` in `frontend/web/eslint.config.js` is empty since T-W1.01; a new entry
  needs owner approval. `make test`/`make lint` = backend + web; CI uses `make test-backend` and
  `make lint-backend` in `foundation`, web checks only in the `web` job.
- Migration 0011 (T-W0.05) must run with the Celery worker and Beat stopped: it may cancel a
  duplicate `processing` task. Reminder push keys now end in `:v{rsvp_version}`, so a reminder
  in flight across the deploy can be pushed twice (accepted, §10.2).
- **Colour values await owner confirmation** on `/dev/ui` (`pnpm --filter web dev`, then
  http://localhost:5173/dev/ui). Until then every colour in `src/styles/tokens.css` is a proposal
  (the monochrome set of T-W1.09, D-14, replaces the T-W1.02 and T-W1.08 colours): glass,
  `brand-panel`, all 8 cover pairs, and tokens not in web_architecture §8: `input` (3:1 control border), `overlay`, `primary-hover`, `danger-hover`,
  `qr-bg`, `qr-fg` (a QR stays dark on white in both themes). `src/styles/tokens.test.ts`
  enforces 4.5:1 text (3:1 borders) in both themes, including text on glass and the brand panel.
- T-W1.09 (D-14): the rail wordmark is 14 px in the 80 px rail (4 px spare; widen the rail to
  96 px if it reads too small). Disabled list rows stay focusable (`aria-disabled`); menu rows use
  the unstyled `DropdownMenuRowItem` inside `ListRow asChild`. `docs/design/refs/sample/proto-1.png`
  and `proto-2.png` stay untracked (not asked to commit; proto-2 holds third-party photos).
- CSS hex colours are allowed only in `tokens.css`; the exemption list is empty since T-W1.08.
- T-W1.08 limits: menus use CSS keyframes, so closing and reopening mid-animation restarts the
  animation instead of reversing (smooth reversal needs a spring library, excluded by the spec).
  Contrast is tested for glass over the page background only, not over content scrolled under it.
  The sign-in QR points to `<origin>/download/`, which 404s until Nginx serves it (T-W8.06).
  Unread badges and the avatar photo wait for T-W5 and T-W6. Screenshots:
  `SCREENSHOTS=1 pnpm --filter web exec playwright test e2e/screenshots.spec.ts` writes
  `frontend/web/screenshots/<hash>/` (git-ignored).
- T-W1.03 i18n: **zh-CN text awaits the owner's check** on `/dev/ui` (language switch and
  Translations table). ms is machine-drafted; every ms key is in `frontend/shared/i18n/review.json`
  until T-W7.04's human review. Hard-coded UI text is a lint error except in `UI_TEXT_EXEMPT`
  (`frontend/web/eslint.config.js`): tests and `/dev/ui` (permanent). `lib/time.ts` shows Asia/Kuala_Lumpur; en uses en-GB patterns
  (10 Dec 2026, 20:00, 24-hour).
- No Nginx config in the repo yet: production must serve `index.html` for unknown paths (SPA
  fallback) or routes such as `/login` and `/status` 404 on reload. Vite dev already does. Owner: T-W8.06.
- ADR 0011 order: T-W3.03's verification reminders need T-W5.01's `in_app` channel; if T-W3.03
  comes first they wait for T-W5.01 (track it then). Badges (T-W6.06) need T-W3.03, T-W5.01,
  T-W5.02 and must be done before T-W8.06. `docs/api/websocket.md` and `openapi.json` gain the
  new events and endpoints in T-W4.05, T-W3.07 and T-W6.06, not in the design commit.
- Roadmap gaps found in T-W0.02: `pg_trgm` and `pg_stat_statements` extensions missing;
  `notifications.device_id` NOT NULL and channel CHECK block email/in-app (T-W5.01).
- Android (frozen) has no verify screen: since 2026-12-11 an unverified account gets 403
  `EMAIL_NOT_VERIFIED` on join and create, which the app shows as a generic error (accepted by
  the owner, web first). The web shows the join prompt with the W3 RSVP button.
- T-W1.05 notes: verification and reset emails are English plain text (no stored locale until
  T-W1.06/T-W1.07). Mail leaves only through the delivery drain (`gatherx.push.dispatch`,
  notifications queue). `make dev` builds `backend/Dockerfile` and starts the Celery worker and
  Beat (compose), which send through Mailpit; Beat runs each drain every 60 s with 25 jobs per
  run, so a backlog delays new mail by a minute per 25 queued events.
  `/auth/register` now needs `JWT_SECRET` (the link key is derived from it), as login already
  did. Forgot and resend answer identically, but an existing account does two more inserts (a
  small timing difference; no password hashing on either path). A reset revokes refresh sessions;
  access tokens already issued live up to 15 min (T-W7.02). The daily cleanup of expired
  `email_tokens` (§10) is not built, as for `refresh_tokens`. On `/create` an
  unverified account sees a verify note and cannot open the review (T-W3.01).
- **Todo, blocks T-W8.06:** decide the RQ1 exploration scheme before the pilot freeze (§14.5);
  leaning to (c) epsilon exploration with logged propensities (owner and supervisor, 2026-12-11).
  v0 is deterministic, so offline replay sees labels only for served items and cannot reweight.
  Options (a) to (e) are in `docs/plans/t-w2.02.md`. Nothing is randomised now (D-19).
- `recommendation_requests.experiment_assignment_id` gets its FK when T-W8.01 builds experiments;
  the §11.1 exclusions other than hosted and joined (T-W2.03) also wait for T-W8.01.
- For You (T-W2.03) never refetches recommendations on focus, reconnect or a timer and keeps the
  list 10 minutes. Only "Picked for you" cards that have an impression ID send view and click
  events (ADR 0015).
- New recommendation snapshots wait for active research consent. The consent flow (T-W8.08)
  awaits ethics-approved text and blocks pilot readiness (T-W8.06).
- `e2e/demo-screenshots.spec.ts` (`DEMO_SCREENSHOTS=1`, never in CI) registers a `shot_*@example.com`
  account each run and leaves it, with its verification token, in the local database (owner
  approved). `DEMO_API_ORIGIN` points the page at another local API (used when port 8000 runs
  old code).
- Demo data: `make seed-demo` / `pnpm seed:demo` (local only; `--join-as`, `--reset`). The worker
  and Beat containers run the image built before 0014: rebuild them with `make dev` after pulling.
- Initial JS budget 250 kB gzip (WA §14); 218.44 kB after T-W3.01. For You is eager as the
  signed-in landing page. CI's web job runs `pnpm --filter web size`; every new page is a lazy route.
- T-W1.06 notes: `username_changed_at` stays NULL on the first set (T-W6.05 decides the 30-day rule).
  Shared schema tests live in `frontend/web/src/lib/schemas.test.ts`, like the
  i18n guards. Sign-up, verification in Mailpit and onboarding on the real stack: T-W8.07.
- T-W1.10 notes: contracts live in `backend/pyproject.toml` `[tool.importlinter]`; a new module
  or top-level package fails `lint-imports` until it is placed in a layer. The network contract
  does not list `urllib` or `http` (import-linter accepts only top-level external names and
  `auth/service.py` uses `urllib.parse`); the owner kept it so on 2026-12-11.
  `tests/backend/unit/test_network_submodules.py` scans `backend/src` instead: `urllib.request`,
  `http.client` and `http.server` only in `integrations`.
- Backend tests (`tests/backend/conftest.py`): with `GATHERX_RUN_INTEGRATION=1` a session fixture
  creates `<database>_test_<hex>` on the server of `DATABASE_URL`, migrates it and drops it at the
  end, so the dev database is never read or written (checked: its row counts are identical after a
  run). The user needs CREATEDB and the extensions (superuser, as in CI and compose). Assertions
  that read a shared table still filter to the test's own user or activity, so a run against any
  database with data also passes (checked on a copy of the dev database with demo data and
  screenshot-account tokens). Extra cost: about 3 s to create and migrate the database.
- Environment: Windows 11, Python 3.14.6, uv 0.13.12, Node 26.14, pnpm 12.25.1, Docker 29.10 /
  Compose 5.8.1. pnpm store `C:\Users\User\AppData\Local\pnpm\store\v11`. Celery only in Docker.
- T-W2.06: `/a/:slug` is signed-in only until T-W3.05 (owner, Q1; web AGENTS rule 13).
  web_architecture §11 still describes it as a public page; T-W3.05 makes that true.
- T-W2.05: `GET /recommendations` takes no area parameter; it always uses the stored home area.
  So For You shows the home area read-only; it is changed in Settings › Account (T-W1.07).
- T-W1.07: no CSP is deployed yet (T-W7.05). `public/theme-init.js` must stay a same-origin file:
  the planned `default-src 'self'` refuses inline scripts. A session that expires (rather than a
  sign-out) keeps the cached theme and language on the sign-in page until the next sign-in.
- T-W7.05: When deploying CSP, investigate the out-of-app `eval` violation reported during the
  T-W1.07 production-build check (PR #12). Repeat the check in a clean browser profile and
  verify the violation's source before changing the policy.
- T-W2.05: `GET /regions` returns no area centroids (the database has them), so the web cannot
  fall back to an area centroid without an API change.

## Later (after the web and the app are done)

- Sentry (error tracking), Prometheus and Grafana (CPU, memory, API metrics). Use their built-in
  dashboards; do not build a custom dashboard.

## Web track (detail: docs/plans/web-roadmap.md)

```
W0 to W2       done (T-W0.01 to T-W0.06, T-W1.01 to T-W1.10, T-W2.01 to T-W2.07)
W3 create+RSVP  T-W3.01 done | T-W3.02 done | W3 review fixes review | categories, levels and pins todo | T-W3.03 todo | T-W3.04 todo | T-W3.05 todo | T-W3.06 todo | T-W3.07 todo
W4 chat         T-W4.01 todo | T-W4.02 todo | T-W4.03 todo | T-W4.04 todo | T-W4.05 todo
W5 calendar     T-W5.01 todo | T-W5.02 todo | T-W5.03 todo | T-W5.04 todo
W6 profile      T-W6.01 todo | T-W6.02 todo | T-W6.03 todo | T-W6.04 todo | T-W6.05 todo | T-W6.06 todo
W7 security     T-W7.01 todo | T-W7.02 todo | T-W7.03 todo | T-W7.04 todo | T-W7.05 todo | T-W7.06 todo (P2, optional)
W8 research     T-W8.01 todo | T-W8.02 todo | T-W8.03 todo | T-W8.04 todo | T-W8.05 todo | T-W8.06 blocked (RQ1 exploration and T-W8.08) | T-W8.07 todo (before T-W8.06) | T-W8.08 blocked (ethics-approved text)
A1 Android      frozen until W8 done (rebuild from finished web)
```

Small tasks after T-W3.02, before T-W3.03 (owner, 2026-12-17)

- W3 review fixes precede Categories, levels and pins. The remaining review findings are tracked
  under T-W3.03 through T-W8.08 in the web roadmap.

- Categories, levels and pins: todo. The "+" dialog lists every active category; add or remove
  (level 1 to 5), pin or unpin (at most 3, only added ones). `PUT /users/me/interests` takes every
  active category (approved; today it sets no upper limit, the 5 is the onboarding form's rule);
  onboarding keeps 1 to 5. Detail in the web roadmap, after the W3 table.

Backlog (owner, 2026-12-16: not scheduled before T-W2.05)

- Account data export and deletion. Likely required by PDPA and the ethics approval; design together with the research consent flow (T-W8.08). Owner to confirm with supervisor whether it is needed before the pilot.

- Use my location (moved out of T-W2.05, owner Q4, 2026-12-16): todo. Browser geolocation,
  coordinates rounded to about 1 km before they are sent, raw coordinates never stored (INV-16),
  area centroid when the user denies location. Note: this involves location data and must be
  written into the ethics application; it touches the decision to have no maps or coordinates and
  needs to be reassessed first.

- Inactive categories: todo. Must be done before any category is set inactive (for example,
  limiting the pilot to the 3 pilot categories).
  - An inactive category cannot be used for a new activity or pinned (pins: done in T-W2.04).
    Today `POST /activities` checks only that the category exists, not that it is active.
  - Pins of an inactive category are ignored in recommendation candidates, For You sections and
    Explore tabs. When every pin is inactive, the user is treated as new and gets the default pins.
  - Existing activities in an inactive category stay listed, and their cards still show the
    category name. Today `GET /categories` returns active categories only, so the web cannot name
    an inactive one: the API has to expose it (for example the category on the activity, or
    inactive categories in the list with their flag).
  - The recommendation candidate rule changes: bump the ranker version or record the change, and
    say which in the PR.

## Backend, research and app tasks

Phase 0 Design freeze
- T-0.01 confirm D-01 to D-03 with supervisor: todo (Aaron)
- T-0.02 ERD `docs/architecture/erd.md` (§6, §8): todo
- T-0.03 state machines `docs/architecture/state_machines.md` (§7): todo
- T-0.04 API contract `docs/api/endpoints.md`, `websocket.md` (§9): todo
- T-0.05 research protocols `research/protocols/` (§11 to §14): todo (human-led); must state the
  common conditions of §14.3 (badges, verification reminders, ADR 0011)
- T-0.06 ADRs 0001 to 0009 (§2.3): todo

Phase 1 Foundation: T-1.08 mobile skeleton frozen (device install deferred).

Phase 2 Auth and users
- T-2.01 auth module: review
- T-2.02 users module: review (category lookup brought forward)
- T-2.03 web auth (cookies, CSRF, single-flight refresh): review
- T-2.04 mobile auth: frozen (runtime checks deferred)

Phase 3 Activities
- T-3.02 activity API ([plan](docs/plans/t-3.02.md)): review
- T-3.04 mobile discovery: frozen

Phase 4 RSVP and waitlist ([plan](docs/plans/phase-4-rsvp.md), [T-4.02](docs/plans/t-4.02.md))
- T-4.01 rsvps, history, EXCLUDE (migration 0005): review
- T-4.02 state machine and lock protocol: review
- T-4.03 concurrency tests INV-01 to INV-05: review
- T-4.04 outbox, dispatcher, Celery, leases: review
- T-4.05 offer expiry, capacity and time changes: review
- T-4.06 web roster: review; mobile RSVP: frozen

Phase 5 Attendance and notifications
- T-5.01 notifications + Expo push (simulated provider): review; push delivery frozen
- T-5.02 standard T-24h and T-2h reminders: review
- T-5.03 QR and GPS check-in: deferred; web QR in T-W8.03
- T-5.04 attendance labels and verification (migration 0009): review
- T-5.05 WebSocket hub `/ws/activities/{id}`: review

Phase 6 Research offline (SIDE)
- T-6.01 synthetic generator ([plan](docs/plans/t-6.01.md)): review
- T-6.02 Kaggle pipeline validation ([plan](docs/plans/t-6.02.md)): blocked, waits dataset approval
- T-6.03 point-in-time features + leakage tests (execplan: yes): todo
- T-6.04 LR, LightGBM, CatBoost, calibration, export: todo
- T-6.05 Poisson-binomial DP with oracle: todo (module exists in `ml/stats`)
- T-6.06 grouping objective, random, snake, GA, property tests (execplan: yes): todo
- T-6.07 CP-SAT benchmark, multi-seed, manifest: todo
- T-6.08 recommendation scoring, MMR, offline harness: todo

Phase 7 Research online: delivered through W8 (T-7.01 to T-7.07).
Phase 8 Product: T-8.01 chat via W4; T-8.02, T-8.03 via T-W8.05; T-8.04 SHAP (P1) todo.
Phase 9 Release: T-9.01 to T-9.04 via T-W8.06; T-9.05 APK frozen.
Phase 10 Pilot and thesis: human-led.

## Session log (last 10)

```
date       | task    | result                                                          | next
2026-12-11 | tests   | Throwaway test database, scoped assertions, spec stops deleting tokens; 273 backend | T-W2.06 plan
2026-12-13 | T-W2.07 | ADR 0015, L1, consent and reuse, mail queue, retention and For You guard. 293 backend, 150 stress executions, 377 web, 73 e2e | Owner merge, then T-W2.06
2026-12-13 | T-W2.07 follow-up | Fixed Retry timing exposed by main CI on PR #4. Recorded iCalendar privacy and legacy retention. 377 web tests and 207.04 kB gzip | Owner merge, then T-W2.06
2026-12-16 | T-W2.06 | Activity page, organiser_name, members-only maps_url, past activities for participants, tab fix, ui-spec decisions; 302 backend, 410 web, 85 e2e; 209.32 kB | Owner merge, then CJK fonts
2026-12-16 | T-W2.04 | Explore: All and pinned tabs, URL filters in Kuala Lumpur days, Hosting/Joined tags, pins dialog (Move up/down), See all; 449 web, 95 e2e; 211.18 kB | Owner merge, then CJK fonts
2026-12-16 | CJK fonts | Noto Sans SC removed, system CJK fonts; zh-CN pages download no CJK font, CSS 61.20 -> 10.34 kB gzip; 453 web, 96 e2e; 211.44 kB | Owner merge, then inactive categories
2026-12-16 | T-W2.05 | Search (titles, Enter only, 2-80 chars), area picker (state, whole state, area) on Explore and Search, shared filter row, search-term log tests; 304 backend, 460 web, 105 e2e; 212.70 kB | Owner merge, then T-W1.07
2026-12-16 | T-W1.07 | Settings page (Account home area, Appearance, Language), GET/PATCH /users/me/settings, theme-init.js before the first paint, For You area link; 315 backend, 480 web, 116 e2e; 215.03 kB | Owner merge, then W3
2026-12-17 | T-W3.01 | /create page (one-action publish, kept draft, preview, review), D-12 ownership, creator-scoped venues, nearby by area centroid, public-only discovery, host seat (0018, 0019); 325 backend, 501 web, 126 e2e; 218.44 kB | Owner merge, then T-W3.02
2026-12-17 | T-W3.02 | Join, waitlist, leave, offers from the activity page; bottom bar after the refined-mono Detail footer, toasts, waitlist position, join attribution (0020), ActivityView.viewer; 340 backend, 530 web, 140 e2e; 221.03 kB | Owner merge, then categories, levels and pins
2026-12-17 | W3 review fixes | Live offer access, account-scoped Web caches, idempotent create, API error contract and Ruff CI (0021). 346 backend, 531 web, 142 e2e, 7 isolated cases passed 20/20 each, 221.37 kB gzip | Owner review, then categories, levels and pins
```
