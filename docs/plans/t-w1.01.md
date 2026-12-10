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
| 2 | `refactor(web): split session into lib/api and features/auth` | `session.ts` |
| 3 | `refactor(web): move organiser console into features/activities` | `activities.ts` |
| 4 | `refactor(web): load categories from GET /categories` | `ActivityEditor.tsx` |
| 5 | `refactor(web): remove map venue picker` | `VenueMap.tsx` (list empty) |
| 6 | `chore: root check, test, lint scripts` | |
| 7 | `docs(plan): close T-W1.01` | |

## Target layout

```
src/main.tsx                         mounts RouterProvider inside AppProviders
src/app/router.tsx                   / -> HomeRoute, /organiser -> OrganiserRoute (lazy), /status
src/app/providers.tsx                the only QueryClient (retry: false, as the console had)
src/routes/{HomeRoute,OrganiserRoute,StatusRoute}.tsx
src/lib/api.ts                       client, CSRF, cross-tab lock, single-flight refresh
src/features/auth/api.ts             getProfile, signIn, register, signOut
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

## Checklist

- [ ] Structure per web_architecture §3; old `src/organiser`, `session.ts`, `styles.css` gone
- [ ] `LEGACY` empty; `eslint-rules.test.ts` asserts it
- [ ] Existing pages work (route tests, e2e smoke)
- [ ] Root scripts; `pnpm test:backend` verified on Windows
- [ ] mobile untouched (diff and lockfile check around commit 5)
- [ ] PLAN.md updated
