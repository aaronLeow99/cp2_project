# frontend/web/AGENTS.md

Local rules for the web app. Root `AGENTS.md` still applies; here this file wins.
Design: `docs/architecture/web_architecture.md`. Tasks: `docs/plans/web-roadmap.md`.
Before any UI work, read `docs/design/ui-spec.md`: it is the UI rule for the web and the app.
Page structure follows `docs/design/refs/LAYOUT.md` (Web part); visual values only from the spec.

## Rules

1. **Refactor, do not restart.** Read the existing component before changing it. Keep working auth,
   API wrapper and pages; move them into the structure below. Delete old code only when its
   replacement is merged and tested.
2. Stack is fixed (web_architecture §2). Anything else: ask first.
3. Structure (web_architecture §3): `app/ routes/ features/<f>/{api.ts,components,hooks} components/{ui,common} lib/ styles/`.
   Only `features/*/api.ts` calls `@gatherx/api-client` (generated, never edit).
4. Server data only in TanStack Query. Zustand for UI state only. Filters, tabs, modals in the URL.
5. RSVP is never optimistic; show the server error code message.
6. Forms: React Hook Form + zod from `frontend/shared/schemas`; messages are i18n keys.
7. Text through `t()` with JSON in `frontend/shared/i18n`; dates through `lib/time.ts`.
8. Tokens only: no raw hex, no off-scale spacing, no inline style except computed sizes. Dark mode works.
9. Use `components/ui` primitives; icon buttons need `aria-label`; no click handlers on `div`.
10. Auth: cookies only, CSRF header on writes, single-flight refresh in `lib/api.ts`. Never store tokens.
11. Realtime: one `/ws/me` socket via `lib/ws.ts`; events patch caches; send chat by REST.
12. Chat is plain text (INV-22); never `dangerouslySetInnerHTML`. Never show `p_attend` (INV-13).
13. `/a/:slug` is for signed-in users only until T-W3.05; T-W3.05 adds a public preview that shows
    no address (INV-20). `/u/:username` works logged out and calls no member-only endpoint.
14. Lazy-load FullCalendar, ECharts, react-easy-crop, `/admin`.
15. `api.ts`, schemas, formatters use no browser APIs (reused by the Android rebuild).
16. Never import from or edit `frontend/mobile/`.

## Commands

```
pnpm --filter web dev        proxy /api /ws /a /u /media to the backend
pnpm --filter web test       Vitest
pnpm --filter web lint       ESLint + Prettier check
pnpm --filter web typecheck  tsc --noEmit
pnpm --filter web e2e        Playwright (needs `make dev`)
pnpm --filter web build
```

## Done

- Component tests: happy, validation, server error, empty (MSW). Playwright when the phase exit needs it.
- axe clean on touched routes; checked at 375 and 1440 px, light and dark; §9 checklist passes.
- New UI text is written in en, zh-CN and ms together (`frontend/shared/i18n`). Review marking
  follows the `PLAN.md` i18n entry; screenshots and the zh-CN and ms layout checks follow the root
  `AGENTS.md` (English screenshots only; the other languages are checked by tests).
- lint, typecheck, test green; `make gen-client` leaves no diff.
