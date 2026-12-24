# GatherX agent guardrails audit

**Phase 1 refresh · 2026-12-10 · read-only · review before Phase 2**

Scope: branch `web/t-w0` at `416f8de` (pushed), after T-W0.01 to T-W0.03. Replaces the
2026-12-08 audit (kept in git history at `af2b032`); its findings are re-scored in the last
section. Active track is the web app (ADR 0010); `frontend/mobile/` is frozen and only read.
Scores are (how often an agent would repeat it) x (damage), each 1 to 5.

## 1. Architecture map

| Folder | Responsibility | Must never |
|---|---|---|
| `backend/src/gatherx/core` | settings, DB engine, Redis, auth primitives, web session cookies/CSRF, errors, logging | import `modules/` (verified: no imports) |
| `backend/src/gatherx/modules/<m>` | one feature: `router -> service -> repository -> models`; `schemas`, `exceptions`, `state_machine` | reach another module's `repository` or `models` (verified: none); call another module except through its `service` (see 2.1) |
| `backend/src/gatherx/outbox`, `worker` | durable outbox and `scheduled_tasks` claiming, Celery dispatch | hold business rules (worker only routes claims to module services) |
| `backend/src/gatherx/realtime`, `integrations` | WebSocket hub, Redis pub/sub, Expo push | query the DB on the event loop; be imported by `modules/` |
| `backend/src/gatherx/ml` | pure algorithms | import framework or persistence code (verified: stdlib only) |
| `database/migrations/versions`, `database/seeds` | append-only Alembic chain; frozen seed SQL (0010) | be edited after merge |
| `frontend/shared/api-client` | generated OpenAPI client | be edited by hand |
| `frontend/web/src` | web app (to be restructured in T-W1.01 into `app/ routes/ features/ components/ lib/ styles/`) | import `frontend/mobile`; call the API outside `features/*/api.ts`; use map libraries |
| `frontend/mobile` | frozen Android app | be edited |

## 2. Boundary violations found

1. **Cross-module imports that bypass `service`** (AGENTS.md section 6 says "only through each
   other's service"). Enums and exceptions are imported directly:
   `rsvp/service.py:13` (`activities.exceptions`), `rsvp/service.py:21`
   (`activities.schemas.ActivityStatus`), `checkin/service.py:7-8`, `checkin/schemas.py:7`,
   `realtime/schemas.py:6-7` (`rsvp.state_machine.RsvpStatus`). Whether shared enums and
   exceptions count as a violation is **unsure**: the rule does not say. Owner decision needed.
2. **Browser APIs in API modules** (web AGENTS rule 15): `frontend/web/src/organiser/activities.ts:12`
   and `session.ts:7` read `window.location.origin` at module load.
3. **Map library in the product** (AGENTS section 7 "No map library"): `organiser/VenueMap.tsx:2`
   imports `react-leaflet` and loads OSM tiles (`VenueMap.tsx:47`). Scheduled for removal in
   T-W3.01.
4. **Raw hex colours** (web AGENTS rule 8): 17 in `src/styles.css`, 37 in
   `src/organiser/organiser.css`.
5. No violation found for: `commit()` outside services, `os.environ` outside `core/config.py`,
   `type: ignore`/`noqa`/`eslint-disable`/`@ts-ignore`, `time.sleep`/`setTimeout`, TODO/HACK
   comments, secret-like literals.

## 3. Copyable anti-patterns

| Where | Pattern | Why an agent copies it |
|---|---|---|
| `worker/dispatch.py:17`, `rsvp/repository.py:143,168,191` | The idempotency key is also a data carrier: the worker splits `rsvp_id:kind:rsvp_version` and uses the third part for the stale-reminder check | Any task that changes a key format (T-W0.05, T-W5.03) silently breaks delivery checks; the key looks like an opaque string |
| `outbox/repository.py:80,107,152` | SQL built with `text(f"""...{queue}...""")` | Safe today (enum table names), but the next agent copies f-string SQL with user values |
| `realtime/router.py:72-90` | Membership re-checked by a DB query per socket every 5 s (via thread pool) | `/ws/me` (T-W4.02) multiplexes many activities; copying this multiplies queries |
| `organiser/ActivityEditor.tsx:9-13` | Category UUIDs and names hard-coded | `GET /categories` exists since T-W0.03; new screens will copy the constant (PLAN.md Known issue, T-W2.04) |
| `main.tsx:48-51` | Routing by `window.location.pathname` switch | Looks like "the router"; T-W1.01 replaces it with React Router |
| `OrganiserPage.tsx:24-27`, `:77` | Own `QueryClient` per page; role check inline in a component | New pages copy a second provider and ad-hoc guards instead of `app/guards.tsx` |
| `organiser/activities.ts:22-33` | 401 retry lives in one feature file, not in `lib/api.ts` | Each new feature re-implements refresh, breaking single-flight |
| `auth/service.py:40-44`, `auth/router.py:96,123` | Service receives a raw Redis client and calls `eval` before the SQL transaction | New rate limits copy raw client access; moved inside a transaction it breaks INV-06 |
| `ActivityAttendance.tsx:59` | `window.confirm` for a destructive action | Bypasses the Dialog component, untranslatable |

## 4. Error-prone APIs

- **Web session** (`session.ts`): writes must go through `browserMutation` (CSRF + cross-tab
  lock); `restoreSession` fails closed when `navigator.locks` is missing (`session.ts:51`), so a
  `null` profile can mean "browser unsupported", not "logged out".
- **Activity writes**: every mutation sends the server `version`; `STALE_ACTIVITY_VERSION` must
  reload, never retry blindly. Time ranges are half-open UTC.
- **RSVP**: `Idempotency-Key` header on join and accept; never optimistic in the UI.
- **`scheduled_tasks`**: insert with `ON CONFLICT (idempotency_key)`; cancel only
  `pending`/`retry_pending`; key format is parsed by the worker (section 3).
- **Outbox lease**: `finish()` succeeds only while the lease holds (`outbox/repository.py:140-170`);
  work that outlives `LEASE` is retried, so consumers must be idempotent.
- **Venues** (since 0010): inline venues on `POST /activities` are assigned the nearest seeded area
  and reuse a same-name venue in that area; `location` may be NULL from T-W3.01 on.
- **Seeds**: `database/seeds/0010_*.sql` are executed by migration 0010 and frozen.

## 5. Current safety net

| Layer | State |
|---|---|
| Python lint | Ruff `select = ["E", "F", "I"]` (`backend/pyproject.toml`): no import-boundary, banned-API or security rules |
| Python types | mypy strict; **1 error** `realtime/schemas.py:49` (PLAN.md Known issues), so `make lint` is red |
| Web lint/format | none: no ESLint, no Prettier, no `lint`/`test` scripts in `frontend/web/package.json` (T-W0.04) |
| Web types | `tsc --noEmit` passes |
| Backend tests | 133 pass with `GATHERX_RUN_INTEGRATION=1`; without it 87 are **skipped and the run still reports success** |
| Mobile tests | `node --test` (frozen app); not in CI |
| Contract | CI regenerates OpenAPI + client and fails on diff |
| Hooks | `.pre-commit-config.yaml` runs Ruff only; not installed (`core.hooksPath` unset, no `.git/hooks/pre-commit`) |
| CI | backend integration on, gen-client diff, `make lint`, web build, Expo config; no web lint/test/e2e |
| Entry point | `make` is not on PATH on the Windows machine; agents run the Makefile lines by hand |
| Invariant tests | named tests exist for INV-01 to 05, 07, 08, 11, 15, 16, 17; none for INV-06, INV-18 |
| Runtime verification | no feature map, no scripted browser checks (Playwright planned in T-W0.04) |

## 6. Top 10 problems

| Rank | Score | Problem | Evidence |
|---:|:---:|---|---|
| 1 | 5x5 | Idempotency keys double as parsed data; format changes break the stale-reminder check silently | `worker/dispatch.py:17`, `rsvp/repository.py:168` |
| 2 | 5x4 | Web rules exist only as prose (tokens only, i18n, no browser APIs in `api.ts`, only `features/*/api.ts` calls the client, no map libs); no web linter at all | web AGENTS rules 3, 7, 8, 15; section 5 |
| 3 | 5x4 | Bad web examples will be moved, not removed, in T-W1.01 (leaflet, hard-coded UUIDs, `window` in API module, path-switch routing, per-page QueryClient) | section 3 |
| 4 | 5x4 | "Green" is ambiguous: skipped integration tests pass, mypy is red, hooks not installed, no `make` on Windows | section 5 |
| 5 | 4x4 | Backend layering is prose-only: Ruff has no import rules; cross-module enum/exception imports already present | section 2.1 |
| 6 | 3x5 | Immutability rules are prose-only: merged migrations, frozen seeds, generated client (CI covers the client only), frozen `frontend/mobile/` | AGENTS sections 4, 8, 11 |
| 7 | 3x4 | f-string SQL in the outbox repository | `outbox/repository.py:80,107,152` |
| 8 | 3x4 | WebSocket membership polling pattern before `/ws/me` | `realtime/router.py:72-90` |
| 9 | 3x4 | Raw Redis access in auth service before the transaction | `auth/service.py:43`, `auth/router.py:96,123` |
| 10 | 3x3 | Doc drift: AGENTS map names `cp2_project/` (repo is `cp2_project-1`); §7.5 success-state wording; §6.2 vs §7.2 `schedule_version` (being fixed in T-W0.05) | PLAN.md Known issues |

## 7. Prior findings (2026-12-08)

| # | Then | Now |
|---:|---|---|
| 1 | RSVP decisions open | Resolved: Phase 4 built and tested (INV-01 to 05) |
| 2 | No CI for the exact change | Open: `web/t-w0` pushed; a CI run on it is **unsure** (not checked) |
| 3 | Check entry points differ | Open (now rank 4) |
| 4 | Boundaries not executable; Redis in auth | Open (ranks 5, 9) |
| 5 | Runtime evidence not repeatable | Open; Playwright planned in T-W0.04 |
| 6 | Web Locks fail-closed | Open; moves to `lib/api.ts` in T-W1.01 |
| 7 | Currency exponent bug | Resolved on mobile (`formatActivityFee`) |
| 8 | Research decisions | Open (owner, T-0.05) |
| 9 | `PLANS.md` vs `PLAN.md`; grouping/skill cycle | Resolved (T-W0.01; §5.3 v3.0). New drift in rank 10 |
| 10 | Category IDs duplicated | Backend resolved (`GET /categories`, T-W0.03); web pending T-W2.04 |

## 8. Notes for Phase 2 onward (owner decisions)

- Phase 3 web linting overlaps T-W0.04 (ESLint, Prettier, Vitest, Playwright are pre-approved
  there). Python boundary rules can use Ruff `flake8-tidy-imports` banned-api (no new dependency);
  `import-linter` would be a new dependency and needs approval (AGENTS section 11).
- Phase 5 (hooks, CI) edits CI: needs approval (AGENTS section 11).
- Phase 7 says "AGENTS.md under 30 lines". The current AGENTS.md is an owner source-of-truth
  document; proposal: only remove lines once a lint rule enforces them, do not rewrite it.
- `frontend/mobile/` stays out of all cleanup.
