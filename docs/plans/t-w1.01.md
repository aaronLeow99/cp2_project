# T-W1.01 Restructure web

Scope and acceptance: `web-roadmap.md` W1. Structure: `web_architecture.md` §3, `frontend/web/AGENTS.md`.
Inventory and target per file: `t-w0.02.md` §2. Lint guardrails and `LEGACY`: `t-w0.04.md`.

## Goal

Move the existing web code into `app/ routes/ features/ lib/ styles/` with React Router, without
changing what users see, and empty the ESLint `LEGACY` list so all six files pass the lint rules.

## Owner decisions (2026-12-10)

- `VenueMap.tsx` is deleted with `leaflet`, `react-leaflet`, `@types/leaflet`. The editor keeps the
  latitude and longitude fields, so creating a venue still works. This is the one intended
  behaviour change.
- Categories come from `GET /api/v1/categories`, filtered to `is_pilot` (the same three as before).
  While loading or after an error the category select is disabled and the editor offers Retry;
  MSW tests cover both states.
- `/status` stays: public operations page, no sign-in; added to web_architecture §4.
- Root `package.json` scripts `check`, `test`, `lint` (+ `:backend`, `:web`) mirror the Makefile;
  both files carry a header comment to keep them in sync. Makefile and CI are not changed.
- `shellEmulator: true` in `pnpm-workspace.yaml` so `GATHERX_RUN_INTEGRATION=1 ...` works in pnpm
  scripts on Windows; verified by running `pnpm test:backend` on Windows.
- Before and after the VenueMap commit: `git diff --stat -- frontend/mobile` is empty and the
  lockfile's mobile `react` and `react-native` versions are unchanged.

## Milestones (one commit each; each passes `make lint`, `make test` and web e2e)

| # | Commit | Removes from `LEGACY` |
|---|---|---|
| 0 | `docs(plans): T-W1.01 ExecPlan` | |
| 1 | `refactor(web): add router and app providers` | `main.tsx`, `OrganiserPage.tsx` |
| 2 | `refactor(web): split session into lib/api and features/auth` | `session.ts`, `activities.ts` |
| 3 | `refactor(web): move organiser console into features/activities` | (path moves only) |
| 4 | `refactor(web): load categories from GET /categories` | `ActivityEditor.tsx` |
| 5 | `refactor(web): remove map venue picker` | `VenueMap.tsx` (list empty) |
| 6 | `chore: root check, test, lint scripts` | |
| 6b | `refactor(web): move styles.css to styles/globals.css` (added, see log) | |
| 7 | `docs(plan): close T-W1.01` | |

## Target layout

```
src/main.tsx                         mounts RouterProvider inside AppProviders
src/app/router.tsx                   / -> HomeRoute, /organiser -> OrganiserRoute (lazy), /status
src/app/providers.tsx                the only QueryClient (retry: false, as the console had)
src/routes/{HomeRoute,OrganiserRoute,StatusRoute}.tsx
src/lib/api.ts                       client, CSRF, cross-tab lock, single-flight refresh
src/lib/api.ts also holds getProfile (restoreSession needs it; lib cannot import features)
src/features/auth/api.ts             signIn, register, signOut; re-exports restoreSession, Profile
src/features/auth/components/AuthPage.tsx
src/features/status/{api.ts,components/ReadinessPage.tsx}
src/features/activities/api.ts       activities, roster, attendance, categories; query keys
src/features/activities/components/  OrganiserPage, ActivityEditor, ActivityRoster,
                                     ActivityAttendance, organiser.css
src/styles/globals.css               was src/styles.css
```

Roster calls stay in `features/activities` (organiser endpoint under `/activities/{id}/rsvps`) so
the console does not import another feature's components; T-W3.03 splits `/a/:slug/manage`.

## Validation

- Per commit: `make lint` and `make test` equivalents (ruff, mypy, web typecheck and lint, mobile
  typecheck; backend pytest with integration, web Vitest), `pnpm --filter web e2e`.
- Route tests (Vitest, MSW): `/` login form, `/status` readiness text, `/organiser` signed-out gate.
- Category tests: loading (select disabled), error (Retry refetches), success (pilot only).

## Decision log

- 2026-12-10: plan approved with the owner decisions above.
- Commit 1: react-router 8 has no `fallbackElement`; a pathless root route with
  `hydrateFallbackElement` keeps "Loading GatherX…" while the lazy organiser route loads. The
  readiness page uses TanStack Query instead of useEffect; the base URL is a prop so
  `features/status/api.ts` stays free of browser globals. Smoke e2e also opens `/organiser` and
  `/status`.
- Commit 2: `getProfile` stays in `src/lib/api.ts` with `restoreSession` (lib cannot import
  features). The organiser API took the shared client and `Schemas` from lib, so `activities.ts`
  left `LEGACY` here instead of in commit 3.
- Commit 4: feature tests cannot import `src/app` (layer rule), so `src/test/render.tsx` wraps
  components in the app providers. Saving is blocked with a message until categories load; the
  select remounts when options arrive so an existing activity keeps its category.
- Commit 5: `pnpm remove` re-resolved expo's `react-dom` peer in the mobile importer
  (19.2.3 -> 19.2.9; react and react-native unchanged). Reverted; the lockfile was edited to drop
  only the five leaflet packages. `pnpm install --frozen-lockfile` accepts it and the mobile
  importer block is byte-identical before and after. `git diff --stat -- frontend/mobile` empty
  before and after.
- Commit 6: `package.json` cannot hold comments, so the sync note is a `"//"` key. Verified on
  Windows PowerShell: `pnpm test:backend` ran 147 tests with the guard on;
  `GATHERX_RUN_INTEGRATION=0` skipped 103. `pnpm check` passed (with `MYPY_CACHE_DIR` pointed at an
  empty folder because of the stale local mypy cache, PLAN.md Known issues).
- Commit 6b: the target layout lists `src/styles/globals.css`; the move was missing from the
  milestone list, so it got its own commit instead of mixing code into the docs commit.
- e2e on this machine first failed with "Invalid hook call": the local Vite prebundle cache held
  React 19.2.3. `pnpm exec vite --force` rebuilt it (PLAN.md Known issues).

## Checklist

- [x] Structure per web_architecture §3; old `src/organiser`, `session.ts`, `styles.css` gone
- [x] `LEGACY` empty; `eslint-rules.test.ts` asserts it
- [x] Existing pages work (route tests, e2e smoke)
- [x] Root scripts; `pnpm test:backend` verified on Windows
- [x] mobile untouched (diff and lockfile check around commit 5)
- [x] PLAN.md updated
