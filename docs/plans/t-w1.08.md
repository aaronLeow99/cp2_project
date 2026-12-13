# T-W1.08 Visual language

Scope and acceptance: `web-roadmap.md` W1 (T-W1.08, inserted before T-W1.05).
Spec: `docs/design/ui-spec.md`. Layout: `docs/design/refs/sample/LAYOUT.md` and the exported
`GatherX Web 界面 Sample.html` (Login, For You and Sidebar artboards). Tokens: `web_architecture.md` §8.

## Goal

Apply the ui-spec visual language (light canvas, near-black text, floating translucent glass for
navigation and overlays, pill controls, fixed-duration motion) to the tokens, the base components,
the AppShell, the For You placeholder and the sign-in page, with the layout and information
structure taken from the approved sample. Colours come from ui-spec and the tokens, not the sample.
Sample text and data are placeholders.

## Owner decisions (2026-12-10)

Tokens and components
- Light: bg `#FFFFFF`, text `#111417`, text-muted `#5F6870` (4.89:1 on glass, 5.67:1 on white).
  `#667078` from the spec start point is 4.36:1 on glass, so it is not used.
- Text on glass is `text`, never `primary`: primary text on glass is 4.46:1. Primary stays for
  icons, dots and filled buttons.
- Cards are separated by `border` and `surface-muted`; `surface` stays white.
- Dark set as proposed (bg `#0B0D10`, text `#E8EAED`, text-muted `#9AA3AB`, glass
  `rgb(30 32 36 / 0.78)`).
- New `--brand-panel`, `--brand-panel-fg`, `--brand-panel-muted`, `--brand-panel-edge`: the
  sign-in brand panel is dark in both themes; the contrast tests cover the pairs.
- All buttons are pills. Control height 48 px below 768 px, 44 px from 768 px.
- Spacing keeps 20 and 64 (used by web_architecture §8) besides the spec steps.
- Dialog and Sheet use `glass-strong` (about 0.92 opaque). The Dialog scales from the centre;
  menus, popovers and tooltips scale from the trigger (`--radix-*-content-transform-origin`).
- No springs: fixed durations hover 120, press 80, release 160, enter 220, exit 140 ms; enter
  `cubic-bezier(0.2,0.8,0.2,1)`, exit `cubic-bezier(0.4,0,1,1)`; all 0 ms with reduced motion.
- Solid fallback (`--glass-solid`) without `backdrop-filter` or with
  `prefers-reduced-transparency: reduce`.

Shell (sample Sidebar)
- Sidebar: GX logo and GatherX, 8 items (For You, Explore, Notifications, Chat, History, Calendar,
  Profile, Settings), Create pill, account card. Items without a page are disabled with
  "coming soon"; Create is disabled until T-W3.01; no unread badges.
- Account card and the rail avatar open a glass menu: Profile (disabled, coming soon), Sign out.
- New `Avatar` component, initials only. The card shows the email until usernames exist (T-W1.06).
- Tablet rail: the same 8 items, a Create icon and the avatar.
- Phone: glass top bar (avatar left, GX logo centre); 5-item floating bottom bar (For You,
  Explore, Create, Chat, Notifications) with `safe-area-inset-bottom`; the avatar opens a left
  Sheet (X style) with Profile, History, Calendar, Settings (disabled) and Sign out. The earlier
  sixth "Account" bottom item is removed. `viewport-fit=cover` in `index.html`.

For You (`/`)
- Search field and region chip ("Malaysia") shown but disabled with "coming soon"; tabs For You
  (selected), Nearby, This weekend, Free only (disabled); empty state "Recommendations arrive in a
  later update", no button.
- Right rail (>= 1280 px): "Your next games" empty state and the "Short a player?" card with a
  disabled Create button. No fake data.

Sign-in
- Left brand panel (`--brand-panel`): logo, headline "Find your people. Fill the table.", pitch,
  category chips, static location line "Malaysia · Kuala Lumpur · Selangor". Right: the form.
- Chips from `GET /categories`, pilot first, at most 6; on error no chips and no error message.
- Label "Email" until T-W1.06; no "Forgot password?" until T-W1.05; no "System status" link
  (`/status` still works); no Google button.
- Floating "Get the app" glass card bottom right with a QR code (`qrcode.react`) to
  `<origin>/download/` (served by Nginx in T-W8.06; 404 in dev). The QR is always dark on white.
- Phone: single column, form first, a download link instead of the QR.
- `auth.css` is deleted and its CSS hex exemption removed.

Process
- Screenshots per commit: `SCREENSHOTS=1 pnpm --filter web exec playwright test
  e2e/screenshots.spec.ts` writes to `frontend/web/screenshots/<short hash>/` (git-ignored):
  login and shell plus `/` at 375, 768, 1440 px, an open account menu, light and dark.
- Only new dependency: `qrcode.react` (pre-approved). After installing, the lockfile mobile block
  must stay at the D-13 baseline (react 19.2.9, react-native 0.86.3).
- All new text in en, zh-CN, ms; every ms key goes into `review.json`.

## Milestones (one commit each; each passes `pnpm check`, web e2e and build, then screenshots)

| # | Commit | Content |
|---|---|---|
| 1 | `feat(web): visual language tokens` | tokens, `glass` and `glass-strong` utilities, keyframes, contrast tests, `/dev/ui` materials, screenshot spec, this plan, LAYOUT.md header |
| 2 | `feat(web): glass primitives and states` | `GlassSurface`, `Avatar`, Button, Input, Badge states, glass overlays and motion, tests |
| 3 | `feat(web): sidebar shell from the layout sample` | AppShell three shapes, avatar menu and drawer, safe area, shell e2e |
| 4 | `feat(web): For You skeleton` | `/` skeleton and empty states |
| 5 | `feat(web): sign-in page from the layout sample` | sign-in page, `qrcode.react`, `auth.css` removed |
| 6 | `docs(plan): close T-W1.08` | PLAN.md, Known issues |

## Validation per milestone

- `pnpm check` (lint, test, typecheck, backend, gen-client without diff).
- `pnpm --filter web e2e` (axe zero violations in light and dark) and `pnpm --filter web build`.
- Screenshots captured for the commit; path reported.
- Commit 5: lockfile mobile block unchanged after `pnpm add qrcode.react`.

## Known limitations

- Menus use CSS keyframes, so closing and reopening mid-animation restarts the animation instead
  of reversing from the current frame. Smooth reversal needs a spring or animation library, which
  the spec excludes.
- Glass contrast is tested only over the page background. Dark content scrolled under a glass bar
  (for example cover images in later tasks) is not covered by the contrast tests.
- `/download/` is not served in development.

## Checklist

- [x] 1 tokens (5fba6d4)
- [x] 2 primitives (cefed8e)
- [x] 3 shell (4ef8725)
- [x] 4 For You (9364a53)
- [x] 5 sign-in (d103ccb)
- [x] 6 close

## Decision log

- 2026-12-10: plan approved with the owner's changes to Q9 (brand panel tokens) and Q12 (chips).
- Found while building, each fixed in the commit that hit it: the shell's NavLink got its function
  `className` through the tooltip trigger's Slot as literal text (For You had no styling since
  T-W1.04); tailwind-merge did not know the shadow tokens (`lib/cn.ts`); a modal dropdown hid the
  page with `aria-hidden` while its controls stayed focusable, so menus are non-modal by default;
  tab sr-only text widened the phone page, so the e2e asserts no horizontal scroll; axe measured
  half-faded controls, so e2e waits for finite animations first.
- Added beyond the plan, for the owner to confirm: `qr-bg` and `qr-fg` tokens, a `home` and a
  `categories` i18n namespace, `common:appMark` and `common:close` keys, `features/activities/api.ts`
  (`useCategories`), and `renderWithProviders` returning its query client.
- Result: 252 web tests, 20 e2e (axe in light and dark at 375, 768, 1440 px), 147 backend tests;
  initial JS 193 kB gzip; lockfile mobile block unchanged (react 19.2.9, react-native 0.86.3).
