# T-W0.04 Web toolchain

## Goal and context

Meet the Web toolchain acceptance criteria in [the Web roadmap](web-roadmap.md#w0-contract-05-week),
including the web lint guardrails from `docs/agent-audit.md`. Before this task the web package had
only `dev`, `build` and `typecheck` scripts, no linter, no formatter and no tests.

## What changed

- Runtime dependencies (first batch, exact versions): `react-router`, `zustand`, `i18next`,
  `react-i18next`, `date-fns`, `@date-fns/tz`, `react-hook-form`, `zod`, `@hookform/resolvers`,
  `lucide-react`, `sonner`, `@fontsource/{inter,space-grotesk,noto-sans-sc}`
  (`@tanstack/react-query` was already there). `react` and `react-dom` 19.2.3 -> 19.2.9, required
  by `react-router` 8.5.3. FullCalendar, ECharts, dnd-kit, react-virtuoso, react-easy-crop,
  qrcode.react and react-day-picker are installed by the task that first uses them (pre-approved).
  shadcn's `clsx`, `tailwind-merge`, `class-variance-authority` come in T-W1.02.
- Dev dependencies: ESLint 9.39.5 with `@eslint/js`, `typescript-eslint`,
  `eslint-plugin-react-hooks`, `eslint-plugin-jsx-a11y`, `eslint-config-prettier`, `globals`;
  Prettier; Vitest, jsdom, Testing Library (`react`, `dom`, `user-event`, `jest-dom`), MSW;
  `@playwright/test` 1.65.2 (matches the cached browser), `@axe-core/playwright`.
  ESLint stays on 9 because `eslint-plugin-jsx-a11y` 6.10.2 does not support ESLint 10 yet.
- Scripts in `frontend/web/package.json`: `test` (vitest run), `lint`
  (`eslint --max-warnings 0 . && prettier --check .`), `format`, `e2e` (playwright test).
- Makefile: new `test-backend` (pytest) and `lint-backend` (ruff, mypy, mobile typecheck);
  `test` and `lint` stay the entry points for backend + web (`test` adds `pnpm --filter web test`,
  `lint` adds web typecheck and lint).
- CI: the `foundation` job runs `make test-backend` and `make lint-backend` (its web build step
  moved out); the new `web` job runs web typecheck, lint, test, build, Playwright Chromium and
  e2e (report uploaded on failure). Web checks run only in the `web` job.
- Existing code: one Prettier commit (formatting only, listed in `.git-blame-ignore-revs`); two
  small fixes found by the new checks: `VenueMap.tsx` effect dependencies (react-hooks, same
  behaviour) and the `AuthPage.tsx` wordmark link (axe `label-content-name-mismatch`: removed the
  `aria-label`, so the link name is its visible text "GatherX").

## Web lint guardrails (`frontend/web/eslint.config.js`)

Messages follow `<what is banned>. Root cause: ... Fix: ...`. `noInlineConfig` is on and lint
runs with `--max-warnings 0`, so an inline `eslint-disable` has no effect and fails lint.

| Rule | Bans | Where |
|---|---|---|
| `no-restricted-imports` | map libraries (Leaflet, react-leaflet, MapLibre, Mapbox, Google Maps, OpenLayers) | `src/**` |
| `no-restricted-imports` | moment, Redux, Socket.IO, styled-components, Emotion | `src/**` |
| `no-restricted-imports` | `frontend/mobile` | `src/**` |
| `no-restricted-imports` | `@gatherx/api-client` outside `src/features/*/api.ts` and `src/lib/api.ts` | `src/**` |
| `no-restricted-imports` | layer crossings: `lib` -> app/routes/features/components; `components` -> app/routes/features; `features` -> app/routes | per layer |
| `no-restricted-syntax` | `dangerouslySetInnerHTML` (INV-22) | `src/**` |
| `no-restricted-syntax` | `p_attend` (INV-13) | `src/**` |
| `no-restricted-syntax` | hard-coded UUID strings | `src/**` |
| `no-restricted-syntax` | `new QueryClient()` outside `src/app/providers.tsx` | `src/**` |
| `no-restricted-syntax` | hex colour literals, and Tailwind arbitrary `[#...]` colours (own message) | `.ts`, `.tsx` in `src/**` |
| `no-restricted-globals` | `window`, `document`, `localStorage`, `sessionStorage`, `navigator`, `location` | `features/*/api.ts`, `lib/time.ts`, `lib/format*.ts`, `**/schemas*.ts` |

Hex colours are allowed only in CSS: tokens live in `src/styles/tokens.css` (T-W1.02); ESLint
does not lint CSS. Hard-coded UI strings get their rule in T-W1.03. "Another feature's
components" (web_architecture §3) needs a plugin, so it is not enforced yet.

`LEGACY` in the config exempts existing files only from the named restrictions; every other rule
still applies to them. T-W1.01 must empty it (the map goes in T-W3.01, category ids in T-W2.04):

| File | Exempt from |
|---|---|
| `src/main.tsx`, `src/session.ts`, `src/organiser/activities.ts` | API client import |
| `src/organiser/ActivityEditor.tsx` | hard-coded UUIDs |
| `src/organiser/OrganiserPage.tsx` | `new QueryClient()` |
| `src/organiser/VenueMap.tsx` | map libraries, hex colours |

`eslint-rules.test.ts` (Vitest, node environment) lints bad snippets with the ESLint API and
asserts that each rule fires, that inline disables are ignored, that a legacy file is exempt only
from its named restrictions, and that clean code passes.

## Tests

- Component tests: `src/**/*.test.tsx` with jsdom (secure origin `https://localhost/` so the
  `__Host-` CSRF cookie is accepted), Testing Library and MSW (`src/test/server.ts`). MSW listens
  at the top of `src/test/setup.ts`, before test modules load, because openapi-fetch binds
  `globalThis.fetch` when a client is created at import time. Unhandled requests fail the test.
  First test: `src/AuthPage.test.tsx` (sign in sends the CSRF header and shows the account; a 401
  shows the server message).
- e2e: `e2e/smoke.spec.ts` checks the login page renders and has no axe violations
  (WCAG 2.0/2.1 A and AA) at 375 and 1440 px. **It mocks the backend with `page.route` and is a
  smoke test only. Every phase exit e2e in `web-roadmap.md` must run against the real backend
  from `make dev`.**

## Milestones and validation

- [x] Populate the local browser cache with `pnpm dlx playwright install chromium`. Launch Chromium
  headless and verify the title of a local data URL.
- [x] Configure the Web toolchain. `pnpm --filter web test` (24 passed), `lint` (clean),
  `typecheck`, `build`, `e2e` (2 passed); `pnpm install --frozen-lockfile`; mobile typecheck.
- [x] Verify the Web CI job on the task branch after push: `web` and `foundation` green on 0520bd4 (owner checked).

## Decision log

- 2026-12-10: The owner approved the browser download. The install used the pnpm dlx cache and
  left workspace dependencies and lockfiles intact.
- 2026-12-10: Owner approved the 9 extra dev dependencies, runtime dependencies in batches, CI as
  a separate `web` job, web lint and test in the Makefile, the hex colour rule, and a separate
  Prettier commit recorded in `.git-blame-ignore-revs`.
- 2026-12-10: Makefile split into `*-backend` targets; CI foundation uses them, web only in the
  web job. Before commit: `frontend/mobile` unchanged and its lockfile importer block identical
  (react 19.2.3, react-native 0.86.3).
- 2026-12-10: ESLint 9 (not 10) for `eslint-plugin-jsx-a11y`; React 19.2.9 for `react-router`.

## Windows verification

Playwright 1.65.2 installed Chromium 159.0.8154.6 (revision 1255). The headless smoke test passed.

| Component | Persistent cache path |
|---|---|
| Browser cache root | `C:\Users\User\AppData\Local\ms-playwright` |
| Chromium | `C:\Users\User\AppData\Local\ms-playwright\chromium-1255` |
| Chromium Headless Shell | `C:\Users\User\AppData\Local\ms-playwright\chromium_headless_shell-1255` |
| FFmpeg | `C:\Users\User\AppData\Local\ms-playwright\ffmpeg-1013` |
| Winldd | `C:\Users\User\AppData\Local\ms-playwright\winldd-1007` |
