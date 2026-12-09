# GatherX Agent Guardrails audit

**Phase 1 · 2026-12-08 · Review ready**

The audit covers the Windows working tree on `auth/t-2.01` at `ecff0a3`,
including uncommitted Phase 2 and 3 work. The scope includes application
code, migrations, tests, build configuration, architecture and research
plans. The next planned product work is the RSVP ExecPlan. Features from
Phase 4 onward are assessed as design and delivery risks where applicable.

## Architecture map

| Area | Current responsibility | Boundary to enforce |
|---|---|---|
| `frontend/web` | Browser login, system status and organiser activity management | Use the generated client. Browser cookies, CSRF and cross-tab refresh belong in the browser session adapter. |
| `frontend/mobile` | Expo login, system status and participant discovery | Use the generated client. Bearer recovery and SecureStore belong in the mobile session adapter. |
| `frontend/shared/api-client` | Typed transport and generated OpenAPI schema | The contract comes from FastAPI. Generated files are regeneration outputs. Neither UI depends on the other or on backend internals. |
| `backend/src/gatherx/core` | Settings, DB and Redis clients, auth primitives, access logs, health and errors | Core supplies infrastructure. Feature rules belong in modules. |
| `backend/src/gatherx/modules` | `auth` manages credentials and token families, `users` owns accounts and roles, and `activities` owns the activity lifecycle | Routers call their service. The use-case service owns the transaction. Cross-feature access uses service entry points. Repositories own persistence and never commit. |
| `database` | PostgreSQL extensions and Alembic revisions | Enforce shared constraints at the DB boundary. Protect applied migrations from edits. |
| `backend/src/gatherx/ml`, `research` | Pure Poisson-binomial implementation and planned research protocols | ML receives plain data and never imports framework or persistence modules. Frozen protocols and experimental configs follow human approval. |
| `tests`, `.github/workflows` | Regression tests, generated-contract check and Foundation CI | Test the exact submitted change. Keep runtime and database checks reproducible. |

The observed cross-feature imports use `users.service`. The frontends use
the generated client, and the current ML module uses only standard-library
imports. The constrained activity range and optimistic version check have
real PostgreSQL coverage. [Auth service](../backend/src/gatherx/modules/auth/service.py#L18)
[Activity service](../backend/src/gatherx/modules/activities/service.py#L91)
[Activity concurrency test](../tests/backend/integration/test_activities_api.py#L202)
[Poisson-binomial module](../backend/src/gatherx/ml/stats/poisson_binomial.py#L1)

## Ranked findings

Scores multiply estimated repetition likelihood by impact, each on a 1–5
scale. They rank guardrail work and do not measure incident probability.

| Rank | Score | Finding and evidence | Why an agent may repeat it |
|---:|:---:|---|---|
| 1 | 5 × 5 | **RSVP design decision.** The capacity check rejects decreases below confirmed count. The protocol leaves the case `confirmed <= new capacity < confirmed + offered` undefined. The current activity service changes time, capacity and cancellation state directly. Once RSVP exists, these paths must share the activity lock and update dependent state atomically. [Design §7.2](architecture/system_design.md#L386) · [INV-01](architecture/system_design.md#L452) · [Activity mutation](../backend/src/gatherx/modules/activities/service.py#L105) · [Existing plan note](../PLANS.md#L51) | The existing edit path is the natural template for implementing RSVP-aware changes. |
| 2 | 5 × 5 | **Current change lacks a CI result tied to its exact contents.** Local HEAD is the Foundation commit and the Phase 2 and 3 source includes modified and untracked files. The Foundation PR result in the plan applies to its own revision. [Current focus](../PLANS.md#L17) · [CI triggers](../.github/workflows/ci.yml#L3) | An agent can carry a historical green status into a later milestone or omit an untracked migration when preparing a commit. |
| 3 | 5 × 4 | **The check entry points cover different suites.** With integration disabled, the local `make test` equivalent passed 6 tests and skipped 31. CI enables backend integration, checks generated output, builds Web, and resolves Expo config. It has no mobile test command. The local `lint` target runs Ruff, mypy and TypeScript, with no frontend lint or formatting gate. [Makefile](../Makefile#L8) · [CI setting](../.github/workflows/ci.yml#L13) · [CI steps](../.github/workflows/ci.yml#L48) | A successful command or a status marked green can be mistaken for full coverage. |
| 4 | 4 × 4 | **The architecture boundaries lack executable checks.** The auth service accepts a Redis client and calls `eval` directly for login and registration rate limiting. The routes call this before the SQL transaction. The design reserves external I/O for integrations. Whether internal Redis infrastructure is meant to share that restriction is unspecified. The current Ruff rule set checks syntax, names and import order. [Limiter](../backend/src/gatherx/modules/auth/service.py#L40) · [Login boundary](../backend/src/gatherx/modules/auth/router.py#L123) · [Design dependencies](architecture/system_design.md#L154) · [Ruff rules](../backend/pyproject.toml#L37) | A new service can copy raw client access and accidentally move it inside a transaction. Cross-layer imports would also pass the current lint gate. |
| 5 | 4 × 4 | **Runtime evidence is hard to repeat.** Prior Edge checks are recorded as results, with no committed browser scenario or feature-to-command map. Mobile Node tests cover pure logic and session transports. They leave SecureStore, route navigation and map-app launch unverified on Android. [Web verification](plans/t-3.03.md#L29) · [Mobile verification](plans/t-3.04.md#L30) · [Mobile test script](../frontend/mobile/package.json#L9) | A later reviewer has to reconstruct the fixture and browser interactions. Type checks and exports can appear complete even when a tap flow has regressed. |
| 6 | 4 × 3 | **Routine browser session recovery depends on Web Locks.** `restoreSession()` returns `null` after the access check fails when `navigator.locks` is unavailable. This is a deliberate fail-closed branch. Native and browser refresh have different guarantees and need separate verification. [Browser locking and refresh](../frontend/web/src/session.ts#L20) · [Mobile recovery](../frontend/mobile/src/features/auth/controller.ts#L98) | A new protected page can interpret `null` as a revoked session or bypass the lock to avoid asking the user to sign in again. The browser support policy needs explicit verification. |
| 7 | 3 × 4 | **Confirmed presentation bug for currency exponents other than two.** The API accepts three-letter currency values and the organiser editor exposes currency input. Mobile divides every fee by `100`. With `1,234` minor units, the local formatter showed JPY 12 instead of JPY 1,234 and KWD 12.340 instead of KWD 1.234. [API schema](../backend/src/gatherx/modules/activities/schemas.py#L22) · [Web input](../frontend/web/src/organiser/ActivityEditor.tsx#L157) · [Mobile formatting](../frontend/mobile/src/app/activities/%5Bid%5D.tsx#L47) | The visible conversion is a plausible shortcut for MYR and could be copied to rosters, receipts or exports. Confirm supported currencies before choosing the fix. |
| 8 | 3 × 4 | **Research decisions and evidence are still open.** The design assigns E-RQ1 by request but describes assignment at publish time without explicitly limiting that rule to activity-level experiments. T-6.05 has a deterministic brute-force oracle through N=12. The configured dev dependencies lack Hypothesis, and the repository's current `research` contents are a README. [Experiment design](architecture/system_design.md#L769) · [Prior protocol finding](../PLANS.md#L52) · [DP oracle](../tests/backend/unit/test_poisson_binomial.py#L15) · [Dev dependencies](../backend/pyproject.toml#L23) | A future implementation can copy the generic assignment timing or present passing code tests as protocol approval or benchmark evidence. |
| 9 | 4 × 3 | **Source-of-truth and dependency documentation drift.** `AGENTS.md` and the design refer to `PLAN.md`. The actual file is `PLANS.md`, and the design's named Open decisions section is absent. The dependency diagram also shows both `grouping -> skill` and `skill -> grouping` above its no-cycles rule. [Agent rules](../AGENTS.md#L16) · [Design status](architecture/system_design.md#L5) · [Dependency diagram](architecture/system_design.md#L154) · [Prior plan finding](../PLANS.md#L48) | Agents may follow a stale milestone or implement both arrows as direct imports and create a cycle. |
| 10 | 4 × 2 | **Category seed rows are repeated in the editor.** The Web dropdown hardcodes UUIDs and labels that also live in the database seed migration. [Editor](../frontend/web/src/organiser/ActivityEditor.tsx#L9) · [Seed migration](../database/migrations/versions/0003_users.py#L28) | A new client will likely copy the constants. A category change then requires updates in multiple places. A canonical read contract would require API approval. |

## APIs and patterns that need care

- **Session and mutations.** Pass Web writes through the session/CSRF adapter
  and Mobile reads through the bearer adapter. Test simultaneous refreshes,
  logout during a request and the branch without browser lock support. Preserve
  replay revocation in the backend. [Browser adapter](../frontend/web/src/session.ts#L34)
  [Mobile race tests](../tests/mobile/session.test.mjs#L97)
  [Server race test](../tests/backend/integration/test_auth.py#L120)
- **Activity versions and cursors.** Send the version granted by the server and
  surface a stale-write response for deliberate reload. Use the opaque cursor
  with its original filters and restart pagination when filters change. Pass
  time ranges as half-open and retain UTC on the wire.
  [Version handler](../backend/src/gatherx/modules/activities/service.py#L91)
  [API conventions](architecture/system_design.md#L475)
- **Locations and logs.** Discovery searches accept coordinate query
  parameters. The app rounds the reference point and the Uvicorn filter omits
  query text. Extending deployment later requires equivalent redaction in the
  proxy and monitoring layers. The test currently covers one access logger.
  [Filter](../frontend/mobile/src/features/discovery/filters.ts#L19)
  [Logging test](../tests/backend/unit/test_access_logging.py#L6)
  [INV-16](architecture/system_design.md#L467)
- **Lifecycle and task data.** RSVP state, history, scheduled work and outbox
  writes belong in one transaction. Table-specific terminal status and live
  offer handling need review in the RSVP ExecPlan. The attendance enum still
  has a pending human decision. [Lock protocol](architecture/system_design.md#L386)
  [Prior open design questions](../PLANS.md#L51)

## Safety net and verification

| Check | Result in this audit |
|---|---|
| `pytest -q -c backend/pyproject.toml -p no:cacheprovider tests/backend` with `GATHERX_RUN_INTEGRATION=1` | 37 passed and 17 subtests passed. Settings pointed at loopback PostgreSQL and Redis. The Foundation test confirmed the DB revision equals the checkout's head and verified PostGIS and `btree_gist`. Two existing dependency deprecation warnings appeared. |
| Same pytest command with `GATHERX_RUN_INTEGRATION=0` | 6 passed and 31 skipped. Demonstrates why a bare local `make test` can provide weaker evidence. |
| `pnpm --filter mobile test` | 11 passed. The Windows sandbox rejected the test workers, so the existing runner was executed with approval. Node reported the existing package-module type warnings. |
| `pnpm --filter web typecheck` and `pnpm --filter mobile typecheck` | Both passed. Existing project versions were Node 26.14.0 and pnpm 12.25.1. |
| Ruff and mypy from the existing backend virtual environment | Ruff passed for `backend/src`, `database` and `tests`. Strict mypy passed for 42 files. Python 3.14.6 was used. |
| OpenAPI and generated TypeScript | Compared the app's rendered schema to the snapshot and the generator output to the TypeScript contract in memory. Both matched. |
| Alembic upgrade SQL | `alembic -c backend/alembic.ini upgrade head --sql` rendered the full chain. This run did not apply it to a fresh database. |
| Local endpoints | `GET http://127.0.0.1:8000/health/ready` reported DB and Redis ready. The local Web `/` returned HTTP 200. Neither HTTP check exercises the interactive UI. |
| Git and local hooks | `git diff --check` passed. `.pre-commit-config.yaml` defines only a Ruff hook. The local checkout had no configured `core.hooksPath` value or default `pre-commit` hook. Two pre-existing inaccessible pytest cache directories appeared during discovery. |

Unverified in this phase are current remote branch protection, a CI run for
the exact working tree, a fresh live database migration, and Android runtime.
Local ignore rules cover `.env`, research data, artifacts and exports. This
audit did not inspect private data or secret values and does not attest to
historical secret scanning. [Ignore rules](../.gitignore#L1)

## Review before Phase 2

Prioritise the existing RSVP decisions around live offers, capacity and lock
ordering. Then design a reproducible local and CI check entry point and
decide which boundary constraints to enforce first. Clarify supported currency
codes before altering fee display. The product roadmap and research approvals
remain with the owner. Phase 2 of Agent Guardrails begins after owner review.

## Follow-up on 2026-12-08

This review completed Agent Guardrails Phase 1. The subsequent Guardrails
design, lint enforcement, cleanup, commit/CI enforcement, runtime automation
and `AGENTS.md` consolidation phases remain open. GatherX Phase 4 is the
separately numbered RSVP product milestone.

| Finding | Current disposition |
|---:|---|
| 1 | The [RSVP ExecPlan](plans/phase-4-rsvp.md) now records the proposed live-offer capacity rule and transaction boundaries. Owner decisions are pending. |
| 2 | The exact local change passed the entry checks. Evidence from a matching remote CI run is still open. |
| 3 | Backend integration and Mobile tests both ran locally. Changes to the routine test entry points and CI remain proposed. |
| 4 | Backend architecture enforcement and Redis boundary clarification remain open. |
| 5 | Both builds and a fresh-database migration passed. Reproducible UI scenarios and Android device verification remain open. |
| 6 | Browser Web Locks support and the fail-closed policy are documented review items. |
| 7 | The working tree now uses `formatActivityFee()` on Mobile. The regression passes for MYR, JPY, KWD and zero. The activity fee is a display field. Payments are out of product scope. [Formatter](../frontend/mobile/src/features/discovery/fee.ts#L1) · [Test](../tests/mobile/discovery.test.mjs#L40) · [Non-goals](architecture/system_design.md#L28) |
| 8 | Research protocol and experiment timing decisions remain open. |
| 9 | Plan references and the diagram's grouping/skill dependency direction remain open. |
| 10 | Category IDs remain duplicated pending a canonical read contract. |

The [local entry evidence](plans/phase-4-rsvp.md#entry-verification-on-2026-12-08)
covers the current working tree and supersedes the earlier check counts
where applicable.
