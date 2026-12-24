# AGENTS.md

Working agreement for AI agents in the GatherX repository. It covers only what the code, lint and tests cannot tell you.
Status, dates, versions and temporary exceptions are in `PLAN.md`. The owner approves every change to this file.

## Sources of truth

If documents disagree, the earlier one in this list wins, and a newer accepted ADR replaces an older one.

1. `docs/adr/`: design decisions
2. `docs/architecture/system_design.md`: the design and invariants `INV-xx`
3. `PLAN.md`: owner decisions `D-xx`, status, active exceptions
4. `docs/plans/web-roadmap.md`, `docs/plans/a1.md`: scope and acceptance
5. `docs/design/ui-spec.md`: all UI work
6. `docs/architecture/web_architecture.md`, `frontend/web/AGENTS.md`: web implementation

Code shows what exists; documents show what is intended. Design documents may name modules that are not built yet.
Read `frontend/web/AGENTS.md` before working in `frontend/web/`. Some tools do not load it automatically.
Ask when this order does not settle a conflict, or when a request contradicts an invariant or ADR.

## Workflow

1. Work on one task, one branch and one open PR at a time.
2. Read the acceptance criteria and the existing code. Reply with a short plan and wait for the owner's approval.
3. Ask before going beyond that plan: features, UI, dependencies, public API, schema, CI, or deleting, moving and renaming files.
4. For work over an hour or across modules, keep an ExecPlan in `docs/plans/<task-id>.md`. Other new `.md` files, except an approved ADR, need approval.
5. Update `PLAN.md`, push, open the PR and stop. The owner merges with a merge commit.

## Before opening a PR

- Run `pnpm check`. Fix the cause of a failure; do not weaken a test or disable a rule.
- Web: also run build, size and the full e2e suite. Android: also run its lint, tests and `pnpm --filter mobile exec expo export --platform android`, plus the emulator when UI changes.
- RSVP, waitlist, sharing, attendance or chat: also run the affected real-stack journeys.
- Migration: upgrade from an empty database and from the previous revision. If it removes or merges data, back up and rehearse on a copy first.
- A new or changed invariant has a `test_invXX_*` test.
- Put commands and real results in the PR, including failures that later passed and anything you did not run.
- If CI cannot run, follow the exception in `PLAN.md`.

## Facts the code does not show

- The web app is the baseline. Android follows it. Changing web code for Android, including moving it to `frontend/shared`, needs approval.
- There is one user type. A host is the creator of one activity, not an account role.
- Non-members do not see an address, coordinates or participants (INV-20). Nobody sees an individual's attendance risk (INV-13). Chat is plain text (INV-22).
- Services own transactions; repositories do not commit. Side effects go through the outbox, never a network call inside a transaction (INV-06).
- Backend API changes are additive unless an accepted ADR allows a breaking change.
- Merged migrations and published research configs, data and results do not change. A new run gets a new version name.
- `unknown` attendance does not mean absent (INV-11). Report research results as measured.
- UI text exists in `en`, `zh-CN` and `ms`. Screenshots are English only and stay out of Git.
- Budget is zero. iOS, maps, payments and trackers are out of scope.
- Development is on Windows. The Celery worker and Beat run in Docker.

## Actions that need an explicit request

- Pushing to `main`, force-pushing, or deleting a branch
- Discarding or overwriting uncommitted work you did not create
- Reading or printing secrets, or touching production
- Installing anything globally or running tools fetched from the network
- Deleting files you did not create, or clearing shared caches

Stage files by name so unrelated changes stay out of the commit.
Secrets, `.env`, participant data, raw datasets and model files are never committed.

## Communication

- Report to the owner in plain Chinese. Code, commits, PRs and documents are in English.
- State what changed, how it was checked, what is unfinished and what you only assume.
- Do not add AI attribution to commits, PRs or documents. The AI-use statement in `README.md` belongs to the owner and stays.
- At the end, run `docker compose stop` unless asked to keep services running, and report leftover processes and files.
