# Guardrails for agent work

ExecPlan for the guardrails PR (D-31 order: after PR 2, before PR 3). It covers checks that stop
an AI agent, or a person, from making a mistake that review would miss: committed secrets or
screenshots, edits to published migrations and research artifacts, AI attribution, repositories
that commit, UI components that load data, and irreversible shell commands. Owner approval:
2026-12-22, items N1 to N9 below, with the owner's amendments.

Each guard was proved the same way: a deliberately wrong example fails, a correct one passes, and
the tree is restored. The results are in the PR description.

## What each item does

| Item | Guard | Where |
|---|---|---|
| N1 | `pnpm check` also runs `ruff format --check`, the app tests (`pnpm --filter mobile test`) and the protected-files check. CI runs the app tests only when `frontend/mobile` or `frontend/shared` changed | `package.json`, `Makefile`, `.github/workflows/ci.yml` |
| N2 | Protected files: a file under `database/migrations/versions/` or `research/artifacts/` that exists on `main` may not be changed or deleted. Line-ending-only changes and new files pass | `scripts/guard.mjs protected` |
| N3 | Repositories never call `commit`, `rollback`, `begin` or `close` (system_design 5.1; services own transactions). `begin_nested` stays allowed | `tests/backend/unit/test_repository_transactions.py` |
| N4 | Web lint: `components/ui` imports no data layer, `components/common`, features, routes, app or the router; `components/common` imports no data layer, features, routes or app, and does not navigate. `frontend/shared` type-checks without DOM types, so shared code cannot use browser APIs | `frontend/web/eslint.config.js`, `frontend/shared/tsconfig.json`, `lint:shared` |
| N5 | Git hooks. `pre-commit`: blocked files (`.env` and `.env.*` except `.env.example`, keys, keystores, Google service files, `secrets/`), secret formats in added lines (only `file:line` is printed), images outside the allowed folders, protected files, Ruff on staged Python. `commit-msg`: AI attribution trailers and lines. CI runs the same checks over the PR's commits (`guard.mjs range`) | `.githooks/`, `scripts/guard.mjs` |
| N6 | Claude Code deny rules (`.env` and `secrets/` reads and edits; force push, remote delete, `--no-verify`, hard reset, discarding checkouts and restores, `git clean`, dropping stashes, `branch -D`, removing Docker volumes, dropping databases; Bash and PowerShell, with `git -C` forms). Codex `forbidden` prefix rules for the same commands | `.claude/settings.json`, `.codex/rules/default.rules` |
| N7 | `pnpm db:backup` and `pnpm db:restore-copy [dump] [--upgrade]`. The copy is always `gatherx_rehearsal`; any other target, `gatherx` included, exits 2. The script never reads `.env`; dumps go to the git-ignored `backups/` | `scripts/db.mjs`, `.gitignore` |
| N8 | GitHub ruleset on `main` (owner, on the website; steps below) | GitHub settings |
| N9 | `a1.md` parity table: no Stats tab; heatmap and radar side by side on desktop, stacked on the phone | `docs/plans/a1.md` |

Allowed image folders: `frontend/web/public/`, `frontend/mobile/assets/`, `docs/design/refs/`,
`research/artifacts/`. Screenshots stay in the git-ignored screenshot folders.

`.pre-commit-config.yaml` is deleted (owner-approved): `pre-commit` was never installed here, and
the hooks above replace it without a network-fetched tool.

## Turning the hooks on

Once per clone: `git config core.hooksPath .githooks` (not `--global`). A clean commit through
both hooks took 0.92 s. `node scripts/guard.mjs scan-tracked` scans every tracked file for the
secret formats; on 2026-12-22 it found 0.

## Known gaps

- Codex rules match exact command prefixes. Not caught: options after the remote and branch
  (`git push origin main --force`), options before the subcommand (`docker compose -p x down -v`,
  `git -C repo push --force`).
- Claude Code: `git push origin :branch` (delete by colon refspec) cannot be expressed as a rule
  without blocking ordinary pushes; it is not blocked.
- A command wrapped in a script, or another program reading `.env`, is not caught by either tool.
  Not tested: the auto-mode check blocked the attempts.
- Not tested for real: `git stash clear` (the owner has a stash) and `docker system prune`.
- Codex on Windows with the unelevated sandbox cannot deny file reads, so it can still read `.env`.
- Hooks run only where `core.hooksPath` is set and can be skipped with `--no-verify` (denied to
  both agents). The CI guard step is the backstop.
- The new CI steps (guard range, conditional app tests, `lint:shared`) are written but have not
  run in CI: the Actions quota is exhausted until 2027-01-01 (PLAN.md Known issues).

## Later

- Claude Code Stop hook (owner, 2026-12-22: moved to later).
- Web lint for `features/*/components` (ui-spec section 1.2 counts them as L3): 87 imports of a
  feature's `api` today, plus 10 files with `useMutation`, 8 with `useQueryClient`, 2 with
  `useNavigate` and 1 with `useQuery`. Cross-feature imports of another feature's internal files:
  108. No code change now; handled in U0 and U2.
- App ESLint: `noInlineConfig` and a ban on literal colour values, after A1.03 merges (its branch
  changes the same config).
- CI check for attribution in the PR description; a check before `gh pr create`.
- `.gitattributes` for line endings (PLAN.md Known issues), then a guard against line-ending-only
  generated files.
- Codex hooks: a `block` there does not reject the turn, and Windows support is not documented.
- Claude Code sandbox on Windows: documentation not read yet.
- The hook step in AGENTS.md (AGENTS.md changes need the owner's approval).

## N8: GitHub ruleset (owner)

1. Settings, General, Pull Requests: keep "Allow merge commits"; clear "Allow squash merging" and
   "Allow rebase merging".
2. Settings, Rules, Rulesets, New branch ruleset: name `main`, enforcement Active, bypass list
   empty (agents use the owner's `gh` login, so anything the owner can bypass, they can too).
3. Target branches: include the default branch.
4. Restrict deletions, block force pushes, require a pull request before merging with 0 required
   approvals.
5. Required status checks `changes`, `foundation` and `web`: wait until the Actions quota resets on
   2027-01-01, or required checks block every merge.
6. Do not require linear history: it conflicts with merge commits.

Check with `gh api repos/<owner>/<repo>/rules/branches/main` (read only). Do not test by pushing
to `main`.
