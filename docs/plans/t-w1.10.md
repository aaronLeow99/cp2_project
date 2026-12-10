# T-W1.10 Backend module boundaries (import-linter) ExecPlan

Status: done 2026-12-11. Plan approved by the owner on 2026-12-11 with answers to Q1 to Q6
(decision log); the proposal below is kept as written, the contracts as built follow it.

## Goal

Make the module boundaries of system_design §5.1 to §5.3 and ADR 0011 machine-checked: a
violating import fails `make lint-backend`, the root `lint:backend` script and therefore CI.
Acceptance: [roadmap T-W1.10](web-roadmap.md#w1-foundation-and-auth-15-weeks).

## Context (read on 2026-12-11)

- Package root `gatherx` (`backend/src/gatherx`). Modules today: `activities`, `auth`, `checkin`,
  `notifications`, `rsvp`, `users`. Shared packages: `core`, `outbox`, `integrations`, `ml`.
  Composition and adapters: `main.py`, `openapi.py`, `realtime`, `worker`.
- Tests, migrations and `research/` are outside the package and are not checked.
- No cycles between modules today. Cross-module imports found (all imports, not only top level):

| Importer | Imports | §5.3 says |
|---|---|---|
| `activities/service.py:37` | `users.service` | allowed (activities -> users) |
| `rsvp/service.py:13,21,22` | `activities.exceptions`, `.schemas`, `.service` | allowed (rsvp -> activities) |
| `rsvp/service.py:53` | `users.service` (roles, skill, names, verified email) | **not listed directly**; reachable via activities |
| `checkin/service.py:27` | `rsvp.service` | allowed (checkin -> rsvp) |
| `checkin/service.py:6-8`, `schemas.py:7` | `activities.service`, `.exceptions`, `.schemas` | **not listed directly**; reachable via rsvp |
| `checkin/service.py:28` | `users.service` | **not listed directly**; reachable |
| `auth/service.py:25` | `users.service` | **auth has no §5.3 line** |
| `notifications/service.py:10-11` | `rsvp.service`, `users.service` | **notifications has no §5.3 line** |
| `realtime/schemas.py:7` | `rsvp.state_machine` | **not a public file** (service, schemas, exceptions) |
| `realtime/router.py`, `realtime/schemas.py` | `activities`, `rsvp`, `users` service/schemas | adapter, not a module |
| `worker/dispatch.py` | `auth`, `checkin`, `notifications`, `rsvp` services | composition, not a module |
| `integrations/realtime.py` | `outbox.repository.Claim` | §5.3 silent |
| modules | `outbox.repository` (enqueue helpers) | §5.3 silent (shared infrastructure) |

## Proposed contracts (`[tool.importlinter]` in `backend/pyproject.toml`, `root_package = "gatherx"`)

1. **Module directions (§5.3).** One `forbidden` contract per module: it may import only the
   modules its arrows allow; every other `gatherx.modules.*` is forbidden. Allowed sets (with
   Q1 and Q2 answered as recommended):
   users: none. activities: users. rsvp: activities, users. checkin: rsvp, activities, users.
   auth: users. notifications: rsvp, users. Later modules get their line when created (chat,
   gear, share, media, recommend, prediction, grouping, skill, experiment, analytics, admin),
   copying §5.3 (for example recommend: users, activities, rsvp, experiment).
2. **No cycles between modules**: an `independence`-style check is too strict (arrows exist), so
   cycles are ruled out by (1): every allowed set points down the §5.3 order.
3. **Public surface**: from outside module X, only `X.service`, `X.schemas`, `X.exceptions` may
   be imported (`main.py` may also import `X.router`). One `forbidden` contract per module with
   `X.models`, `X.repository`, `X.router`, `X.state_machine`, `X.tasks` as forbidden targets and
   every other module plus `realtime`, `worker`, `integrations` as sources. If the installed
   import-linter offers a `protected` contract type, use it instead (one contract per module).
4. **Badges (ADR 0011, INV-26)**: `gatherx.modules.badges` must not import
   `gatherx.modules.experiment`, `.prediction`, `.recommend`, `.grouping` (the roadmap T-W6.06
   line adds `grouping`; ADR 0011 names the first three). Direct and indirect imports.
5. **`ml` is pure (§5.3)**: `gatherx.ml` imports nothing else from `gatherx`.
6. **Layers**: `core` imports no `modules`, `outbox`, `integrations`, `realtime`, `worker`;
   `modules` import no `realtime`, `worker`, `main`.
7. Optional (ask): network libraries (`smtplib`, `urllib.request`, `httpx`, `requests`) only in
   `integrations` (§5.3 "the only place that performs external network I/O"), using
   `include_external_packages`.

## Milestones

| # | Commit | Work | Validation |
|---|---|---|---|
| 1 | `chore(backend): add import-linter` | Add `import-linter` to the backend `dev` group (owner approved), `uv lock`; contracts 1, 2, 5, 6 for existing modules; run `lint-imports` from `make lint-backend` and the root `lint:backend` script (CI already calls `make lint-backend`, so `ci.yml` is unchanged) | `lint-imports` green; a temporary forbidden import (e.g. `users` -> `rsvp`) turns it red, then removed; `make lint test` green |
| 2 | `chore(backend): enforce module public surface` | Contract 3; the Q3 fix if approved | green; temporary `rsvp` -> `activities.repository` import turns it red |
| 3 | `chore(backend): badges import contract` | Contract 4 (and the Q4 choice) | green; a temporary `badges` -> `experiment` import turns it red |
| 4 | `test(backend): keep the import contracts` | A unit test reads `[tool.importlinter]` and asserts the required contract names and the badges forbidden list exist, so deleting a contract fails CI | test green; `make lint test` green |
| 5 | `docs(plan): close T-W1.10` | PLAN.md status, Known issues, session log; system_design is not edited (frozen): if Q1 or Q2 changes §5.3, an ADR first | — |

Each milestone also runs `make lint-backend`, `make test-backend` and `make gen-client` (no diff).

## Questions for the owner (existing code vs. contracts)

- **Q1. Direct or reachable arrows?** Read strictly (only the arrows written), three existing
  imports violate §5.3: `rsvp -> users` (`rsvp/service.py:53`), `checkin -> activities`
  (`checkin/service.py:6-8`, `checkin/schemas.py:7`) and `checkin -> users`
  (`checkin/service.py:28`). Read as layers (a module may use anything its arrows reach, e.g.
  rsvp -> activities -> users), all three are allowed. Recommendation: layers (reachable), which
  keeps the code as is and still forbids cycles and upward imports.
- **Q2. Modules without a §5.3 line:** `auth -> users` and `notifications -> rsvp, users` exist.
  Recommendation: allow exactly these in the contract and record it in PLAN.md; if you want
  §5.3 itself to list them, that is a design change and needs an ADR first.
- **Q3. `realtime/schemas.py:7` imports `rsvp.state_machine.RsvpStatus`**, a non-public file.
  `rsvp/schemas.py` already imports `RsvpStatus`, so changing that one import line to
  `gatherx.modules.rsvp.schemas` fixes it without behaviour change. Or: allow `state_machine` as
  public for `rsvp`. Recommendation: change the import line (not business code; asking because
  it is outside the contracts themselves).
- **Q4. Contracts on modules that do not exist yet** (`badges`, `experiment`, `prediction`,
  `recommend`, `grouping`). If import-linter rejects a contract naming a missing module (checked
  in milestone 1), choose: (a) empty placeholder packages with only a docstring
  (`gatherx/modules/badges/__init__.py` and so on) so the contract is live now, or (b) keep the
  badges contract text in the config commented out and switch it on in T-W6.06's first commit.
  Recommendation: (a) for `badges` and the three forbidden targets only.
- **Q5. Non-module packages:** treat `core` and `outbox` as shared infrastructure every module
  may import; `integrations` may import `core` and `outbox` (today `outbox.repository.Claim`);
  `realtime` and `worker` may import module `service`/`schemas` only; `main.py` may import
  routers. Confirm.
- **Q6. Contract 7 (network I/O only in `integrations`)**: include now or leave out?

## Risks

- import-linter needs the package importable (`uv run` with `backend/src`); `lint-imports` runs
  through `uv run --project backend --locked`, like ruff and mypy.
- Per-module forbidden contracts grow with each new module; each future module task adds its
  line (written into the module's task when it starts).
- New dependency: `import-linter` (dev only; owner approved for this task). It pulls `grimp`
  (Rust extension wheels for Windows and Linux). If no wheel exists for Python 3.14 on Windows,
  stop and ask.

## Contracts as built (`backend/pyproject.toml`, `[tool.importlinter]`)

| id | Type | Rule | Deliberate violation shown to fail |
|---|---|---|---|
| `top-level-layers` | layers, exhaustive | `openapi` > `main` > `worker` \| `realtime` > `modules` > `integrations` > `outbox` > `core` \| `ml` (covers proposed contracts 5 and 6) | `core` -> `modules.users.service`; `outbox` -> `integrations.smtp`; `ml` -> `core.config`; an unplaced top-level package |
| `module-layers` | layers, exhaustive | `checkin` \| `notifications` > `rsvp` > `activities` \| `auth` > `users` (proposed 1 and 2) | `users` -> `rsvp.service` (upward); `activities` -> `auth.service` (independent siblings); an unplaced module |
| `module-internals` | forbidden, wildcards | `modules.*.models`, `.repository`, `.state_machine`, `.tasks` only inside their own module (proposed 3) | `rsvp` -> `activities.repository`; `checkin` -> `rsvp.models`; `realtime` -> `rsvp.state_machine`; `worker` -> `users.models`; `main` -> `rsvp.repository` |
| `routers-in-main` | protected | `modules.*.router` imported only by `main` | `checkin` -> `rsvp.router`; `worker` -> `activities.router` |
| `adapters-public-surface` | forbidden | `realtime`, `worker` import no `modules.*.exceptions` | `realtime` -> `activities.exceptions`; `worker` -> `rsvp.exceptions` |
| `network-in-integrations` | forbidden, external | `aiohttp`, `ftplib`, `httpx`, `requests`, `smtplib`, `socket`, `urllib3` only in `integrations` (proposed 7) | `auth` -> `smtplib`; `core` -> `httpx`; `worker` -> `socket`; `notifications` -> `requests` |

Each violation was a throwaway file (or one appended line in `main.py`), `lint-imports` exited 1
naming the contract, and the change was removed. `tests/backend/unit/test_import_contracts.py`
asserts every contract id and its key settings and that both lint targets run `lint-imports`;
weakening the network list made it fail.

Not in the network list: `urllib` (import-linter accepts only top-level external names, so
`urllib.request` cannot be forbidden without `urllib.parse`, used by `modules/auth/service.py:9`
for URL parsing) and `http` (same reason, `http.HTTPStatus`). Listed for the owner, code not
changed.

## Decision log

- 2026-12-11 Q1: layers (indirect arrows allowed; no cycles, no upward imports); code unchanged.
- 2026-12-11 Q2: `auth -> users` and `notifications -> rsvp, users` allowed as they are; PLAN.md
  Known issues says to add them to §5.3 at the next system_design revision; no ADR now.
- 2026-12-11 Q3: approved; `realtime/schemas.py` imports `RsvpStatus` from `rsvp.schemas`
  (df9232f). `rsvp/schemas.py` re-exports it with `import ... as RsvpStatus`, which mypy strict
  needs for an explicit export.
- 2026-12-11 Q4: no placeholder packages; the badges contract is in T-W6.06's acceptance.
- 2026-12-11 Q5: confirmed as proposed.
- 2026-12-11 Q6: network contract added; existing violations listed, not fixed.
- One wildcard `forbidden` contract replaces the per-module contracts of proposal 3: import-linter
  skips overlapping source and forbidden pairs, so a module may use its own internals and new
  modules are covered without a new contract.
- Top-level layers cover proposed contracts 5 (`ml` pure) and 6 (`core` imports nothing above).

## Progress

- [x] Read §5.1 to §5.3, ADR 0011, roadmap T-W1.10 and every cross-module import.
- [x] Owner answered Q1 to Q6 and approved the plan.
- [x] df9232f refactor(realtime): import RsvpStatus from rsvp.schemas
- [x] fe51ab7 chore(backend): add import-linter with layer contracts
- [x] 5f9599d chore(backend): enforce module public surface
- [x] a4097b9 chore(backend): keep network libraries in integrations
- [x] 010fda4 test(backend): keep the import contracts
- [x] docs(plan): close T-W1.10 (this file, PLAN.md, roadmap order)
