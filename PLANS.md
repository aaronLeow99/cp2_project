# PLAN.md

Living execution plan for GatherX. Agents read this at the start of every session
and update it at the end of every task.

## Maintenance rules

- Only one task is `in_progress` at a time.
- Status values: `todo`, `in_progress`, `blocked`, `review`, `done`.
- Only the current phase and the next phase are written in full detail.
  Detail a phase before starting it (rolling-wave planning).
- When a phase is done, collapse each of its tasks to one line.
- The Session log keeps the last 10 entries. Move older entries to `docs/plan_history.md`.
- Design changes never happen here. Write an ADR and update `system_design.md` first.
- References like `§6` point to `docs/architecture/system_design.md`.

## Current focus

- Phase: 6 Offline research
- Current task: T-6.02 Kaggle pipeline validation
- Status: in progress — local validator and full regression checks passed. External validation awaits source approval. See [T-6.02](docs/plans/t-6.02.md).
- Foundation: PR #1 CI passed. Main CI is pending merge. Android device verification is deferred.
- Next task: run T-6.02 against the approved dataset. T-5.03 remains deferred.

## Known issues and tech debt

### T01 rerun — environment and architecture assessment (2026-12-03)

Status: review. This is the requested rerun of the previous assessment. The current plan uses T-0.xx identifiers and names T-0.02 as the next task. The current system design identifies itself as V2.1 and frozen except for pending decisions. The rerun uses that text as review evidence and leaves the roadmap and design decisions intact.

#### Verification evidence

| Check | Observed result |
|---|---|
| `git rev-parse --short HEAD`, `git ls-files`, `git status --short` | HEAD `7d76c89`, zero tracked files, and the current scaffold and design documents are untracked. No CI execution was verified. |
| Tool version commands | Windows x64 build 26200, PowerShell 5.1.26100.9818, Git 2.55.0.windows.2, Python 3.14.6, pip 26.1.2, Node.js 26.14.0, npm 11.21.3, Java 27.0.1. |
| `py -0p`, `py -3.12 --version` | Only CPython 3.14 was listed. The launcher reported no 3.12 runtime. |
| PATH, WSL and Android checks | uv, pnpm, Corepack, Make, Docker/Compose, psql, redis-cli, adb and Gradle were not found on PATH. Docker's default CLI and Android's default SDK paths were absent. Android SDK variables were unset. WSL reported it was not installed (`wsl --status` exit 50, `wsl -l -v` exit 1). |
| Static checks | Python parsed `main.py` with `ast`, and parsed `backend/pyproject.toml` and `package.json` with `tomllib` and `json`. `git check-ignore` confirmed that `.env` is ignored and `.env.example` is visible. |
| Backend smoke and test tooling | Ran the current CI OpenAPI assertion against the source tree with `backend/src` on the import path. It exited 1 at import because FastAPI is missing. `python -m pytest --version` exited 1 because pytest is missing. There are no application tests or lockfiles to run against. |
| Integration coverage | Compose, migrations, web and Android builds and the generated client remain unverified. The current repository has no Makefile, migration revision, frontend package manifests, ADR directory or research protocol directory. |

#### Findings and proposed decisions

| ID | Finding | Proposed resolution and gate |
|---|---|---|
| R01 | V2.1 §4 and the §14.5 manifest specify Python 3.14. README and AGENTS.md specify 3.12. Compose and CI actually use 3.11 with pip, and `pyproject.toml` allows 3.11+ with only FastAPI and Uvicorn declared. | **Foundation blocker.** Confirm whether V2.1's Python 3.14 is intentional before provisioning or pinning a runtime. Align docs, package metadata, local tooling, CI, images and the manifest after approval. The local 3.14 installation is candidate evidence only. |
| R02 | README, AGENTS.md and the design refer to `PLAN.md`, but the actual file is `PLANS.md`. V2.1 points to an “Open decisions” section that does not exist. The plan names D-01 through D-03, while the design also references D-05 and D-06 without a consolidated status. | Confirm the canonical plan filename and decision register. Keep supervisor confirmation and ADR 0007 under T-0.01. This rerun records pending questions without changing any approval status. |
| R03 | The scaffold has `backend/migrations/` and `backend/tests/` instead of the documented roots. Compose runs only the placeholder API and the CI assertion covers only `/health`. The plan requires PostgreSQL/PostGIS, Redis, Mailpit, `/health/live` and `/health/ready`. Current ignore rules also lack the planned research-data, artifact and export exclusions, and `.env.example` does not yet list the §16.5 variables. | Close these scaffold gaps in T-1.01–T-1.06. Confirm in T-0.04 that the health routes are unprefixed as shown in §16.2 and identify the Web dev proxy path for the generated client. |
| R04 | §5.3 lists both `grouping → skill` and `skill → grouping` while forbidding cycles. §7.2 puts outbox and scheduled-task writes inside the RSVP transaction, while the plan introduces the dispatcher and outbox in T-4.04 and scheduled tasks in T-5.02. Earlier activity cancellation may also require those writes. | Define ownership and event direction in the ADRs. Identify the earliest producer and explicitly schedule its transactional write support there if required. Full dispatch, workers and reminder delivery may retain their own milestones. |
| R05 | §7.2 rejects decreases below confirmed count but leaves open what happens when the new capacity is above confirmed count and below confirmed plus offered (INV-01). §6.9 uses `published` for terminal outbox events, while §7.5 uses `succeeded` in a shared lifecycle. The attendance state machine starts at `pending`, which is absent from the persisted label enum. | Resolve these points before T-0.02/T-0.03 freeze the ERD and transition tables. Specify the handling of live offers on both capacity reduction and time changes, whether `pending` is represented by the absence of a label, and the terminal status by table. Preserve INV-01 and the pending D-02 decision. |
| R06 | The research design now supplies RQ1 scoring and 24-hour attribution, RQ2 cutoffs and cold-start policy, and RQ3 objective and benchmark budgets. Formal protocols remain absent. §14.1 gives E-RQ1 a request-level unit, while §14.2 describes assignment at activity publish time without limiting that rule to activity-level experiments. §12.2 forbids late features, but the validation and calibration partitioning and as-of availability rules still need protocol detail. | Resolve assignment timing by experiment under T-0.01/T-0.05. Confirm primary outcomes, temporal calibration procedure, exclusions, missing-data rules and sample-size framing in the human-led protocol review. Keep the Beta(8,2) prior and stated benchmark budgets as written pending any reviewed change. |

#### Dependency and Foundation gates

- For the approved Python version, create an uv lock and verify reproducible installs, imports, and a worker/Beat smoke test on Linux. Celery does not support native Windows. Current CatBoost and OR-Tools release files demonstrate CPython 3.14 wheel availability for Windows and Linux x64, which does not establish compatibility of the complete pinned stack. Check the selected Celery version, native libraries, and the target image architecture, especially if ARM64 deployment is later selected. [Celery platform support](https://docs.celeryq.dev/en/latest/faq.html) · [CatBoost release files](https://pypi.org/project/catboost/) · [OR-Tools release files](https://pypi.org/project/ortools/)
- The proposed local setup follows §16.1: run PostgreSQL/PostGIS, Redis and Mailpit in Linux Compose, and run FastAPI, Vite and Expo locally. Run Celery on Linux when introduced. Docker Desktop with WSL 2 is a candidate after its host prerequisites are verified. T-1.02 should prove image startup and health, extension availability, and Redis persistence/eviction configuration. T-1.04 should prove the first migration on a fresh database. [Docker Desktop prerequisites](https://docs.docker.com/desktop/setup/install/windows-install/)
- Validate the selected Expo/React Native pairing with the Node and pnpm versions before pinning the workspace. Validate the corresponding Android SDK, JDK and Gradle versions before the T-1.08 device install. A USB device provides a target for the APK and does not replace the Android SDK for a local native build. [Expo SDK compatibility](https://docs.expo.dev/versions/latest/) · [React Native environment setup](https://reactnative.dev/docs/set-up-your-environment)
- The Phase 1 exit evidence should include locked backend and frontend dependency installs, green CI with real PostgreSQL and Redis, deterministic OpenAPI/client generation, and a successful ready check from both the web console and Android development build. T-0.02 remains the next planned task, subject to approval. The Foundation sequence and existing task statuses are unchanged.

---

### Windows environment and cleanup audit (2026-12-03)

Status: review. Foundation work is paused pending environment migration and explicit approval of cleanup paths. Only documentation was changed in this audit. Source, lockfiles, development tools, caches and Docker volumes are excluded from cleanup.

#### Tool discovery

`Get-Command -All` and `where.exe` found Git, Node, npm, Python and WSL in the active process PATH. The persisted Windows PATH also contains the pnpm, uv, Docker and WSL installation paths below. Those entries were missing from the active process PATH. Direct executable calls confirmed the installations. The process environment is stale. The checks do not establish which VS Code or parent process retained the older environment.

| Tool | Executable or entry point | Verified version |
|---|---|---|
| Git | `C:\Program Files\Git\cmd\git.exe` | 2.55.0.windows.2 |
| GitHub Desktop bundled Git | `C:\Users\User\AppData\Local\GitHubDesktop\app-3.6.2\resources\app\git\cmd\git.exe` | 2.53.0.windows.3 |
| Node.js and npm | `C:\Program Files\nodejs\node.exe`, `C:\Program Files\nodejs\npm.cmd` | 26.14.0 and 11.21.3 |
| pnpm | `C:\Users\User\AppData\Local\pnpm\bin\pnpm.cmd`, launches the installed pnpm executable under `PNPM_HOME\global\v11` | 12.25.1 with automatic package-manager selection disabled for the probe |
| Python | `C:\Users\User\AppData\Local\Python\pythoncore-3.14-64\python.exe` | 3.14.6. The launcher and uv listed only 3.14, and `py -3.12 --version` reported no matching runtime. |
| uv | `C:\Users\User\.local\bin\uv.exe` | 0.13.12 |
| Docker CLI | `C:\Users\User\AppData\Local\Programs\DockerDesktop\resources\bin\docker.exe` | 29.10.1. Docker Desktop registration reports 4.101.0. |
| Docker Compose | `C:\Users\User\AppData\Local\Programs\DockerDesktop\resources\cli-plugins\docker-compose.exe` and its hard link under `resources\bin` | v5.8.1 via `docker compose version` |
| WSL | `C:\Windows\System32\wsl.exe` and the installed `C:\Program Files\WSL\wsl.exe` | 3.0.5.0, kernel 6.18.58.1-1 |

The WindowsApps and Python bin launchers resolved to the same Python 3.14.6 runtime. npm launchers and Compose hard links are entry points for their respective installations. The distinct GitHub Desktop Git belongs to that application and should be retained. The task-local pnpm 10.28.2 is a second pnpm installation. WSL distribution enumeration failed with E_ACCESSDENIED in the sandbox and reported no registered distributions outside it. Docker Desktop processes are running. The sandbox denied access to the Linux Engine named pipe, and the outside-sandbox probe was stopped after the server did not return a version.

#### Task-specific temporary artifacts

| Exact path | Purpose and dependency | Logical bytes | Cleanup proposal |
|---|---|---:|---|
| `C:\Users\User\AppData\Local\Temp\gatherx-stage1-node` | Temporary pnpm 10.28.2 npm prefix. No source script, CI step or documentation invokes it. It is the only copy of the pinned version found in the audited locations. | 17,526,462 | Remove after choosing a compatible persistent pnpm path and verifying the migration. |
| `C:\Users\User\AppData\Local\Temp\gatherx-stage1-pnpm-store` | Task-only pnpm content store. `node_modules/.modules.yaml` records its `v10` subdirectory as `storeDir`. The virtual store is in the repository's `node_modules/.pnpm`. | 412,803,036 | Remove after the existing dependency tree is migrated and verified against a persistent store. |
| `C:\Users\User\AppData\Local\Temp\pip-build-tracker-rhn3oewo` | Empty temporary directory left by the initial failed pip probe, confirmed by an outside-sandbox read. It has no project dependency. | 0 | Safe to remove after approval. |
| `C:\Users\User\AppData\Local\Temp\pip-target-_cz2uacb` | Empty temporary target created by that same initial probe. It has no project dependency. | 0 | Safe to remove after approval. |

Total measured logical size is 430,329,498 bytes (410.39 MiB). Actual disk recovery is unverified because package files may be hard-linked or deduplicated. `gatherx-stage1-python` is absent. No separate task-specific downloaded archive, installation script or test artifact was found in the inspected locations. The denied PyPI escalation was not retried. Shared npm, pnpm and uv caches, the workspace dependency tree, and the installed tools are excluded from the deletion proposal.

#### Migration and verification

1. Refresh the Windows session PATH. For testing within an older session, resolve the existing tools by their absolute paths or amend only the current process PATH. Keep permanent workflows on the standard tool commands.
2. Resolve pnpm and lockfile compatibility before dependency reinstallation. `package.json` pins pnpm 10.28.2, while the installed persistent pnpm is 12.25.1. The unchanged lockfile (SHA-256 `5784631559C807699D54196B2AE143253B17D29CBB9FDDE493DD58AA9373C1A7`) also predates five manifest edits: Web `@types/react-dom`, Mobile `@react-native/metro-config`, `react-native-reanimated` and `react-native-worklets`, and API-client `typescript`. A frozen install needs matching manifests. Obtain approval before any version or lockfile decision, authorized lock update, network access, or reinstall. Then install with `pnpm install --frozen-lockfile` against the compatible version's persistent store and confirm `storeDir` no longer points to TEMP.
3. Resolve the interpreter baseline before running uv. The requested 3.12 is absent and is excluded by the current `requires-python = ">=3.14,<3.15"` and CI's 3.14. Reuse the existing uv after the interpreter decision and package access approval. pytest is already declared in the dev dependency group. Keep the project environment and lockfile managed through uv. Neither `backend/.venv` nor `backend/uv.lock` exists yet.
4. Regenerate the OpenAPI artifacts once the backend environment is usable. Run the Web build and both type checks, Expo config and device checks, and the backend tests before cleaning up the pnpm directories. After specific cleanup approval, recheck the same workflows and metadata.

Actual results: `docker compose config --quiet` passed with a process-only placeholder password, and the frontend lockfile checksum remained unchanged. The standalone Poisson-binomial suite passed all three tests, and 12 Python sources parsed. The installed pnpm 12 attempted an automatic offline pre-run dependency check and was blocked at its store lock. It did not report a successful install. Direct local TypeScript execution confirmed the Web and Mobile type checks fail because the generated schema is absent and installed package links are missing (`@types/react-dom`, Expo, Expo Router and React Native). The Web build stopped at type checking. Expo config and Android build remain blocked by missing dependencies, and adb was absent from PATH and the default SDK location. Full pytest, API service checks, database migration and live Docker service checks remain unverified.

---

### Foundation environment recovery (2026-12-05)

Status: review. The local Foundation checks pass with the existing Windows toolchain. The owner deferred the Android device demo. GitHub Actions passed on [Foundation PR #1](https://github.com/aaronLeow99/cp2_project/pull/1). The main-branch run remains pending merge.

| Area | Verified evidence |
|---|---|
| Toolchain | Python 3.14.6, uv 0.13.12, Node.js 26.14.0 and pnpm 12.25.1. The package-manager pin and both dependency lockfiles are aligned. No global tools were installed. |
| Backend | `uv sync --locked` resolved and installed 41 packages in `backend/.venv`. Ruff and strict mypy passed. pytest passed all six tests with real PostgreSQL and Redis. Two upstream deprecation warnings remain in FastAPI/Starlette test dependencies. |
| Docker | Engine 29.10.1 and Compose 5.8.1. PostgreSQL 16/PostGIS and Redis 7 were healthy. Redis reported `noeviction`. Alembic upgraded the fresh database to `0001_baseline`, and the integration test confirmed both extensions and the revision. A git-ignored local `.env` was created with a generated development password. |
| API contract | Regenerated `docs/api/openapi.json` and `frontend/shared/api-client/src/generated/schema.ts` twice and matched the output hashes. |
| Web | Production build and type check passed. Vite preview proxied to the running API and Microsoft Edge rendered `db ok, redis ok`. The temporary browser profile was removed after the check. |
| Expo | Type check, public configuration, and Android JavaScript bundle export passed. The offline Expo dependency check returned success with its offline-mode limitation. Android SDK/adb were not found in PATH, environment variables, or the standard install locations. The USB phone demo remains open. |
| Cleanup | Removed the two empty pip directories and the temporary pnpm tool and store listed in the previous audit. The old store's workspace junction was removed as a link before the directory was deleted. `node_modules/.modules.yaml` points to `C:\Users\User\AppData\Local\pnpm\store\v11`. After deletion, the offline locked installs, Web build, Mobile type check and all six backend tests passed again. |
| CI | Local checks ran on Windows. The Foundation files are untracked and were not published, so GitHub Actions on main has not been verified. |

The owner deferred the USB Android development build until it is needed. The Foundation CI result on main remains open. T-2.01 authentication is the first business task. The Phase 0 supervisor decisions remain pending.

---

## Phase 0 - Design Freeze

Exit: ERD, state machines, API contract and research protocols written and reviewed.

### T-0.01 Confirm D-01, D-02, D-03 with supervisor
- Status: todo (human task, Aaron)
- Acceptance: written confirmation recorded in `docs/adr/0007-independent-experiments.md`

### T-0.02 ERD document
- Status: todo
- Refs: §6, §8
- Scope: `docs/architecture/erd.md`
- Acceptance:
  - Mermaid ER diagram for all tables in §6, grouped by domain, with PK/FK
  - Every CHECK, UNIQUE, EXCLUDE and partial index from §6 listed per table
  - Each table marked with its phase (P0, P1, P2)

### T-0.03 State machine document
- Status: todo
- Refs: §7
- Scope: `docs/architecture/state_machines.md`
- Acceptance: Mermaid diagrams plus a transition table (from, event, guard, to, side effects)
  for activity, RSVP, attendance label, grouping run, task processing

### T-0.04 API contract document
- Status: todo
- Refs: §9
- Scope: `docs/api/endpoints.md`, `docs/api/websocket.md`
- Acceptance: every endpoint with method, path, role, request/response fields, error codes;
  WebSocket envelope and each event payload with `event_version`

### T-0.05 Research protocols
- Status: todo (human-led; agent formats only)
- Refs: §11 to §14
- Scope: `research/protocols/rq1_recommendation.md`, `rq2_intervention.md`, `rq3_grouping.md`
- Acceptance: unit, eligibility, arms, primary and secondary outcomes, exclusions,
  missing-data rule, analysis method, stopping rule

### T-0.06 ADR set
- Status: todo
- Scope: `docs/adr/0001` to `0009` (titles in §2.3)
- Acceptance: each ADR has Context, Decision, Alternatives, Consequences (max one page)

---

## Phase 1 - Foundation

Exit: empty repo to green CI; App and Web can call `/health/ready` through the generated client.

### T-1.01 Repository scaffold
- Status: todo
- Scope: root files (`.gitignore`, `.editorconfig`, `.env.example`, `.dockerignore`,
  `package.json`, `pnpm-workspace.yaml`, `Makefile` skeleton, `.pre-commit-config.yaml`)
- Acceptance:
  - `.gitignore` excludes `.env`, `research/data/*` (except README and synthetic generator),
    `research/artifacts/`, model files, exports
  - `.env.example` lists variable names only (§16.5)

### T-1.02 Development compose
- Status: todo
- Refs: §10.4, §16
- Scope: `compose.yaml`, `database/init/01_extensions.sql`
- Acceptance:
  - postgres with PostGIS, `btree_gist`, `pg_stat_statements`
    (`shared_preload_libraries` configured)
  - redis with `maxmemory-policy noeviction` and AOF on
  - mailpit
  - `make dev` brings all three up healthy

### T-1.03 Backend skeleton
- Status: todo
- Refs: §5, §9.2
- Scope: `backend/pyproject.toml` (uv), `src/gatherx/main.py`, `core/*`
- Acceptance:
  - config via pydantic-settings; sync engine and per-request session
  - structlog JSON logs with `request_id` (taken from `X-Request-ID` or generated)
  - standard error envelope and error-code registry
  - `/health/live` and `/health/ready` (ready checks DB and Redis)

### T-1.04 Alembic and first migration
- Status: todo
- Refs: §6.1
- Scope: `backend/alembic.ini` -> `database/migrations/`
- Acceptance: identity tables (`users`, `user_roles`, `consent_records`, `refresh_tokens`,
  `device_tokens`) migrate up and down on an empty DB

### T-1.05 Continuous integration
- Status: todo
- Scope: `.github/workflows/ci.yml`
- Acceptance: lint, typecheck, unit tests, integration tests with postgres + redis services,
  migration from empty DB; runs on every PR

### T-1.06 OpenAPI snapshot and generated client
- Status: todo
- Refs: §9
- Scope: `docs/api/openapi.json`, `frontend/shared/api-client`, `tests/contracts`
- Acceptance: `make gen-client` regenerates both; CI fails if either differs from committed files

### T-1.07 Web skeleton
- Status: todo
- Scope: `frontend/web`
- Acceptance: Vite + React + TS strict + Tailwind + shadcn/ui + React Router + TanStack Query;
  a page shows `/health/ready` result through the generated client; `/api` proxied in dev

### T-1.08 Mobile skeleton
- Status: todo
- Scope: `frontend/mobile`
- Acceptance: Expo + Expo Router + NativeWind; development build installed on an Android phone;
  a screen shows `/health/ready` result through the generated client

---

## Phase 2 - Authentication and users

Exit: register, log in, refresh and log out work on App and Web; security tests pass.

### T-2.01 Auth module
- Status: review (local migration, nine tests, lint, type checks and client generation passed).
- Refs: §15.1, §9
- Acceptance: register, login, refresh, logout; Argon2id; access JWT 15 min;
  refresh token 30 days, rotated atomically, family revoked on reuse;
  login and register rate-limited; uniform errors (no account enumeration)

### T-2.02 Users module
- Status: review. Migration 0003, twelve backend tests, lint, type checks and client generation passed.
- The interests foreign key required bringing forward the launch category lookup from T-3.01. Venue and activity work remains in Phase 3.
- Refs: §6.1, §15.2
- Acceptance: `GET/PATCH /users/me`, interests with self-skill 1 to 5, multi-role,
  consent records with separate `terms` and `research` types and withdrawal

### T-2.03 Web authentication
- Status: review. Thirteen backend tests, Web build and Edge registration, sign-in, cross-tab refresh and sign-out passed.
- Acceptance: httpOnly Secure SameSite=Lax cookies, CSRF token + Origin check, single-flight refresh

### T-2.04 Mobile authentication
- Status: review. Six session tests, a live API smoke test, both type checks, and Android bundle export passed. Native installation and SecureStore runtime verification are deferred by the owner.
- Acceptance: SecureStore, single-flight refresh, logout clears tokens and device token

### T-2.05 Security tests
- Status: done. Sixteen backend tests with live PostgreSQL and Redis and six Mobile tests passed. Lint, type checks and repeatable client generation passed.
- Acceptance: refresh replay revokes family; another user's resources return 403/404 (IDOR)

---

## Phase 3 - Activities

### T-3.01 Venue and activity data model
- Status: done. Migration 0004 passed upgrade and scoped downgrade, and all 32 backend tests passed.
- Refs: §6.2, §7.1, INV-15, INV-18
- Acceptance: retain the T-2.02 category lookup; store PostGIS venues and finite half-open activity ranges; enforce reference, capacity, fee, skill and status constraints; default new activities to draft at version 1.

### T-3.02 Activity API
- Status: review. Thirty-seven backend tests, Ruff, mypy, generated API artifacts and both frontend type checks passed.
- Refs: §§7.1, 9.1–9.3 and 15.2.
- Acceptance: role- and owner-scoped create, edit, publish and cancel; optimistic versions protected by row locks; category, time and distance search with keyset pagination; stable error codes and complete API contract.
- See [T-3.02](docs/plans/t-3.02.md) for API behavior and verification.

### T-3.03 Web organiser
- Status: review. Web build and type checks, live organiser and participant checks in Edge, and backend and Mobile regression tests passed.
- Scope: organisers' activity list, draft form, venue selection and publish/cancel controls through the generated client.
- Acceptance: an organiser can create and edit their own draft, select a venue on the map, publish and cancel under the version contract, and reload a stale record after a conflict.
- See [T-3.03](docs/plans/t-3.03.md) for verification.

### T-3.04 Mobile discovery
- Status: review. The mobile client passed live API checks for cursor pagination, time and distance filters, draft visibility and published activity details. Android bundle export and all regression checks passed.
- Scope: signed-in activity list, detail, distance/time filters and Google Maps/Waze links.
- Acceptance: participants see upcoming published activities, can load subsequent pages, open a detail view and follow a venue map link. On-device acceptance remains deferred by the owner.
- See [T-3.04](docs/plans/t-3.04.md) for the distance reference point, map-link verification and remaining UI checks.

## Phase 4 - RSVP and waitlist

- [ExecPlan and local evidence](docs/plans/phase-4-rsvp.md). The owner approved Celery, the active-offer capacity and time-change rules, and the two RSVP read interfaces.
- T-4.01 rsvps, rsvp_status_history, EXCLUDE constraint — review. The owner selected `pending` as the initial attendance cache. PostgreSQL rejected duplicate and overlapping occupied RSVPs. Fresh and incremental migration checks passed, and the local development database is on `0005_rsvps`.
- T-4.02 RSVP state machine and lock protocol (§7.2) — review. Join, accept and cancel routes, atomic history and side effects, receipt replay and internal expiry passed local checks. Review [decisions and verification](docs/plans/t-4.02.md) before T-4.03.
- T-4.03 concurrency tests INV-01 to INV-05 — review. 100 concurrent requests confirmed one last seat. All five invariant races passed.
- T-4.04 outbox, dispatcher, Celery, queues and leases — review. Lease reclaim, bounded retries, broker recovery and duplicate suppression passed. A Celery worker consumed a task through local Redis.
- T-4.05 offer expiry and activity changes — review. PostgreSQL checks verified the scheduled expiry consumer, occupied seat limits, time-conflict withdrawal and replacement of shortened deadlines.
- T-4.06 Mobile RSVP flows and Web roster — review. Bearer and cookie access, roster ownership and paging passed locally. Edge rendered the live roster, and Web and Android bundles built. Android device acceptance remains deferred.

## Phase 5 - Attendance and notifications (outline)

- T-5.01 device tokens, Expo push integration, idempotent notifications, receipt polling — review. Local schemas, device routes, Android opt-in, delivery and receipt flow passed verification with a simulated provider. Device delivery remains deferred.
- T-5.02 scheduled_tasks: standard T-24h and T-2h reminders — review. Confirmation schedules future thresholds. Cancellation and rescheduling revoke obsolete jobs. Migration backfill and simulated push checks passed.
- T-5.03 QR check-in (signed rotating token) and GPS check-in (§15.3) — deferred by owner on 2026-12-08.
- T-5.04 attendance events, labels, organiser verification, label finalisation (§7.3) — review. Owner-only Web verification and append-only corrections passed; the worker finalises unresolved bookings as `unknown`. The research protocol and exemptions remain pending D-02.
- T-5.05 WebSocket hub with Redis pub/sub, handshake auth, versioned envelope — review. Uvicorn delivered a committed activity event through PostgreSQL and Redis. Integration tests verified membership and RSVP event privacy. `websockets` 16.1.1 is locked with uv.

## Phase 6 - Research offline (outline)

- T-6.01 synthetic data generator (§§11.3, 12.2, 12.5, 13.4, 14.5) — review. The offline CLI produced 120 activities and 588 confirmed bookings with seed 42. Time-order, label, capacity and reproducibility checks passed. See [T-6.01 verification](docs/plans/t-6.01.md).
- T-6.02 Kaggle pipeline validation (§12.5, data never committed) — in progress. Offline CSV validation passes fixture tests. Version 5 of the proposed Medical Appointment No Shows data awaits owner approval.
- T-6.03 point-in-time feature builder and leakage tests
- T-6.04 LR, LightGBM, CatBoost, calibration, metrics, model export with checksum
- T-6.05 Poisson-binomial DP with brute-force oracle test
- T-6.06 grouping: objective, size vector, random, snake, GA, property tests
- T-6.07 CP-SAT benchmark, multi-seed runs, experiment manifest
- T-6.08 recommendation scoring, MMR, offline evaluation harness

## Phase 7 - Research online (outline)

- T-7.01 experiment module: experiments, immutable configs, stratified permuted-block assignment
- T-7.02 recommendation module: candidates, scoring, MMR, requests, impressions, viewability events
- T-7.03 team-draft interleaving (P1)
- T-7.04 prediction module: scheduled scoring, decision-time predictions, model loading
- T-7.05 risk assessment and intervention policy, arm gating (INV-13)
- T-7.06 grouping module: runs (202 + task), selection, results, WebSocket events
- T-7.07 skill module: OpenSkill prior, idempotent updates, history, recompute on correction

## Phase 8 - Product completion (outline)

- T-8.01 chat (text only, P1)
- T-8.02 research dashboard with materialized views
- T-8.03 admin moderation: reports, blocks, audit log
- T-8.04 SHAP explanations on research dashboard (P1)

## Phase 9 - Release readiness (outline)

- T-9.01 core E2E: register -> RSVP -> check-in; full -> waitlist -> promote; create -> group -> result
- T-9.02 production compose, Nginx, TLS, routes (§16)
- T-9.03 backup, restore drill to a clean machine, smoke tests
- T-9.04 external monitoring, Sentry scrubbing, SLO checks
- T-9.05 Android release APK, signed, served from `/download/`

## Phase 10 - Pilot and thesis (human-led)

- Freeze configs and model versions; run pilot; analysis in `research/`; thesis writing

---

## Session log (last 10)

```
date       | task  | result                                         | next
2026-12-08 | T-4.03 | One confirmation from 100 simultaneous last-seat requests; five invariant races passed | T-4.04
2026-12-08 | T-4.04 | Durable leases, retries and a Celery task through local Redis verified | T-4.05
2026-12-08 | T-4.05 | Scheduled expiry, capacity policy and rescheduling passed on PostgreSQL | T-4.06
2026-12-08 | T-4.06 | Mobile RSVP and Edge roster passed local checks; 90 backend tests passed | T-5.01 after owner review
2026-12-08 | T-5.01 | Device API, simulated push/receipt flow, Android bundle and 98 backend tests passed | T-5.02 standard reminders
2026-12-08 | T-5.02 | Standard reminder timing, backfill and stale delivery suppression verified in 108 backend tests | T-5.03 QR and GPS check-in
2026-12-08 | T-5.04 | T-5.03 deferred. Attendance API, worker, Web build and `0009_attendance` verified in 113 backend tests | T-5.05 realtime hub
2026-12-08 | T-5.05 | Real Uvicorn cookie handshake, PostgreSQL outbox, Redis delivery and access controls passed | Owner review
2026-12-08 | T-6.01 | Seed 42 produced a reproducible synthetic dataset; 121 backend and 12 Mobile tests passed | T-6.02 after owner review
2026-12-08 | T-6.02 | Offline validator passed seven fixture tests and 128 backend tests | Await approval or local Kaggle source file
```
