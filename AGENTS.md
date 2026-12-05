# AGENTS.md

Instructions for AI coding agents (Codex) working in the GatherX repository.
This file is loaded automatically at the start of every session.
Keep it short and stable. Change it only when a rule keeps being broken or the workflow changes.

## 1. Project in one paragraph

GatherX is a final year project (FYP): an activity coordination platform for futsal,
badminton and board games. Android app (participants) + Web console (organisers,
admins, researchers) + one FastAPI backend (feature-first modular monolith).
Three research components: activity recommendation (RQ1), no-show prediction with a
risk-based intervention (RQ2), and GA team formation benchmarked against CP-SAT (RQ3).
Solo developer, zero budget, Android only (no iOS).

## 2. Sources of truth (read in this order)

1. `docs/architecture/system_design.md`: WHAT to build. Frozen. Invariants are `INV-xx`.
2. `docs/adr/`: WHY a design changed. Any change to system_design needs a new ADR.
3. `PLAN.md`: WHAT to do now. Task IDs `T-x.yy`, status, acceptance criteria, session log.
4. Nested `AGENTS.md` files in subdirectories add local rules (most specific wins).

If code, PLAN.md and system_design.md disagree, do not guess: stop and ask the user.
Read only the system_design sections referenced by the current task.

## 3. How to work a task

1. Open `PLAN.md`. Take the task the user names, or the "Next task" in Current focus.
2. Read its acceptance criteria and the referenced system_design sections.
3. Reply with a short plan: files to change, tests to add, risks, open questions.
   Wait for approval unless the user said "go ahead".
4. Implement in small steps. Keep the diff focused on this task (aim for under 300 lines).
5. Run the checks in section 5. Fix failures. Never weaken, skip or delete a test to pass.
6. Update `PLAN.md`: task status, one line in Session log
   (`date | task | result | next step`), and anything unfinished under Known issues.
7. Stop. Do not start the next task unless asked.

ExecPlans: for a task marked `execplan: yes` in PLAN.md, or any task touching more than
one module or expected to take over an hour, first write `docs/plans/<task-id>.md` with:
goal, context, step-by-step milestones, validation commands for each milestone,
decision log, progress checklist. Keep it updated while working; it is the handoff
if the session ends mid-task.

## 4. Repository map

```
frontend/mobile      Expo + React Native app (routes in src/app/, Expo Router)
frontend/web         React + Vite console (pages/, features/)
frontend/shared      api-client (GENERATED, never edit by hand), schemas (zod, forms only)
backend/src/gatherx
  core/              config, database, security, permissions, errors, logging, health
  modules/<name>/    router.py service.py repository.py models.py schemas.py
                     [state_machine.py exceptions.py tasks.py]
  integrations/      Expo push, SMTP, weather: all external I/O lives here
  outbox/            outbox events and dispatcher
  worker/            Celery app and schedules only (no business logic)
  ml/                pure algorithms: no FastAPI, no database imports
database/            Alembic migrations, init SQL, seeds
tests/               backend/{unit,integration,concurrency,property}, contracts, web, mobile, e2e
research/            configs (read-only for agents), protocols, simulation, pipelines, benchmarks
infra/               nginx, deploy / backup / restore scripts
```

## 5. Commands

```
make dev               start postgres, redis, mailpit; run api with reload
make lint              ruff, eslint, prettier --check
make typecheck         mypy, tsc
make test              unit + integration + property
make test-concurrency  concurrency tests against real PostgreSQL
make migrate           alembic upgrade head
make gen-client        regenerate OpenAPI snapshot and frontend api-client
make benchmark         offline research benchmarks
```

If a target does not exist yet, run the underlying command and note it in PLAN.md.
Passing means: `make lint typecheck test` is green and `make gen-client` leaves no diff.

## 6. Backend rules (Python 3.14)

- A module talks to another module only through that module's service.
- Dependency direction: router -> service -> repository -> models. Routers never use repositories.
- Services own the transaction. Repositories may `flush()`, never `commit()`.
- SQLAlchemy 2.0 **sync** only. No blocking DB call inside `async def`:
  use `def` endpoints or `run_in_threadpool`. WebSocket loops never query the DB inline.
- No external network call inside a DB transaction (INV-06).
- After-commit side effects go through `outbox_events`; time-based jobs through
  `scheduled_tasks` (INV-07). Every retryable task has an idempotency key (INV-08).
- Domain errors raise module exceptions mapped to the standard error envelope and codes.
- Constraints live in the database (CHECK, UNIQUE, EXCLUDE, FK), not only in Python.
- Time: `timestamptz` in UTC, ranges half-open `[start, end)` (INV-15). Money: integer minor units.
- Lists use keyset pagination. Load relations explicitly (`selectinload`) to avoid N+1.
- Full type hints. Ruff and mypy must pass.

## 7. Frontend rules (TypeScript strict)

- Call the backend only through `frontend/shared/api-client`.
- OpenAPI (generated from FastAPI) is the single API contract. zod is for forms only.
- Server state: TanStack Query. Client state: Zustand. No `any` without a reason comment.
- Token refresh is single-flight. Mobile stores tokens in SecureStore; web uses httpOnly cookies.
- Never display an individual attendance probability anywhere (INV-13).

## 8. Database and migrations

- Schema changes only through new Alembic revisions in `database/migrations/versions/`.
- Never edit or delete a migration that is already merged to `main`.
- Every migration must upgrade from an empty database in CI.

## 9. Research and ML rules

- `ml/` is pure and deterministic given a seed. Record seed, config hash and version.
- Features are point-in-time: only data with timestamp <= `feature_cutoff_at` (INV-10).
- Never use an `unknown` attendance label as a negative example (INV-11).
- Never edit `research/configs/` or a frozen experiment config. Propose the change instead.
- Offline benchmarks use a fixed evaluation budget and several seeds, not wall-clock time.
- Never invent results. Report only numbers produced by scripts, with the command used.

## 10. Testing

- Each invariant has a test named after it, e.g. `test_inv01_no_overbooking`.
- Concurrency tests use real PostgreSQL from compose, never mocks.
- Algorithms get property tests (Hypothesis) and small brute-force oracles.
- Tests are added or updated in the same change as the code.

## 11. Boundaries

Ask first before: adding a dependency; changing the public API or WebSocket events;
schema changes outside the task; editing CI or deploy files; deleting or renaming files or modules.

Never: commit secrets, `.env`, real participant data, raw Kaggle data or model artifacts;
connect to production; force-push; disable tests; log tokens, passwords or precise
locations (INV-16); introduce microservices, Kubernetes, Kafka, GraphQL or async SQLAlchemy.

## 12. Definition of done

- [ ] Acceptance criteria in PLAN.md are met
- [ ] Lint, typecheck and tests are green; generated client is up to date
- [ ] Any migration upgrades from an empty database
- [ ] Object-level permission checks are in place
- [ ] Errors use standard codes; logs carry `request_id`
- [ ] Research data is captured if the feature feeds an RQ
- [ ] PLAN.md is updated

## 13. Communication

- Reply to the user in Simplified Chinese. Keep code, identifiers, commits and docs in English.
- Finish every task with: what changed, how it was verified (commands and results), open questions.
- Commit format: `feat(rsvp): ...`, `fix(auth): ...`, `test(grouping): ...`,
  `refactor(...)`, `docs(...)`, `chore(...)`.
- If a requirement is unclear, ask one precise question instead of guessing.




## Development Environment and Resource Hygiene

- Detect and reuse existing compatible development tools before installing anything.
- Do not duplicate installed tools or create unnecessary temporary environments.
- Diagnose PATH and executable discovery issues before attempting alternative installations.
- Use pnpm for frontend dependencies and uv for backend dependencies.
- Install testing libraries as declared project development dependencies.
- Use standard persistent package caches unless isolation is explicitly required.
- Preserve dependency lockfiles and reproducible environments.
- Do not install global software without approval.
- Do not bypass previously denied permissions.
- Track every task-specific temporary artifact by absolute path, purpose and cleanup status.
- Request approval for the exact paths before deleting temporary artifacts. Ask before reinstallation or network access needed to replace tooling.
- Clean up confirmed task-specific temporary artifacts after successful verification.
- Never clear shared caches or system directories indiscriminately.
- Never make permanent development workflows depend on temporary paths.
- Report environment changes, installations and remaining temporary artifacts at task completion.