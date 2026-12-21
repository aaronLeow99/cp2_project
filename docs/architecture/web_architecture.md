# Web architecture

How `frontend/web` is built. Backend rules, data and invariants: `system_design.md` v3.0.
API names follow system_design §9.3 exactly; do not invent endpoints. Decision: ADR 0010.

## 1. Principles

1. Server is the source of truth; the client never decides capacity, waitlist or permissions.
2. Refactor the existing console; keep its working auth, API wrapper and pages, move and restyle them.
3. URL holds filters, tabs, dates and modals. Every screen is linkable.
4. Non-DOM code stays reusable for the Android rebuild (`frontend/shared/`).
5. Accessible and translated from the first commit (WCAG 2.2 AA; en, zh-CN, ms).

## 2. Stack (pre-approved)

| Concern | Choice |
|---|---|
| Build | Vite, React 19, TypeScript strict |
| Routing | React Router data router, modal routes (background location) |
| Components | shadcn/ui on Radix (Dialog, DropdownMenu, Popover, Sheet, Tooltip, Command, Tabs) |
| Styling | Tailwind CSS v4 + CSS variable tokens |
| Icons, toasts | lucide-react, sonner |
| Server state | TanStack Query v5 |
| UI state | Zustand (sidebar, drafts, WS status only) |
| API client | openapi-typescript + openapi-fetch (generated) |
| Forms | React Hook Form + zod (`frontend/shared/schemas`) |
| Calendar page | `fullcalendar` 7.2.0 (MIT standard DayGrid and TimeGrid) and its required `temporal-polyfill` 1.0.9 (MIT), lazy-loaded on `/calendar`. Version 7 supplies standalone CSS. Version 6 injects styles at runtime and requires a CSP nonce. |
| Date picker | react-day-picker in Popover |
| Drag and drop | dnd-kit (core, sortable) |
| Charts | ECharts (tree-shaken) |
| Long lists | react-virtuoso |
| Date and time | date-fns + @date-fns/tz (store UTC, show user zone, default Asia/Kuala_Lumpur) |
| i18n | i18next + react-i18next, JSON in `frontend/shared/i18n` |
| QR | qrcode.react |
| Image crop | react-easy-crop (server re-encodes, INV-23) |
| Fonts | @fontsource Inter, Space Grotesk (self-hosted); Chinese uses the system CJK font |
| Realtime | native WebSocket wrapper `lib/ws.ts` |
| Tests | Vitest, Testing Library, MSW, Playwright, axe-core |

Never: map libraries, Redux, CSS-in-JS, Socket.IO, moment, trackers, paid packages,
FullCalendar premium.

## 3. Folder structure

```
frontend/web/
├── index.html  vite.config.ts  package.json  playwright.config.ts
├── e2e/                         Playwright journeys (one per phase exit)
└── src/
    ├── main.tsx
    ├── app/                     router.tsx, providers.tsx, guards.tsx, layouts/ (AppShell, AuthLayout, PublicLayout)
    ├── routes/                  thin route components: read params, compose features
    ├── features/
    │   ├── auth/  onboarding/  discovery/  activities/  rsvp/  share/
    │   ├── chat/  notifications/  calendar/  profile/  settings/  admin/
    │   └── <feature>/ api.ts  components/  hooks/   (*.test.tsx next to code)
    ├── components/
    │   ├── ui/                  shadcn primitives (styled by tokens)
    │   └── common/              EmptyState, ErrorState, Skeletons, PriceBadge, UserChip, ShareDialog
    ├── lib/                     api.ts (client, CSRF, refresh), ws.ts, time.ts, share.ts, errors.ts
    └── styles/                  tokens.css, globals.css
frontend/shared/
├── api-client/                  generated
├── i18n/                        en/ zh-CN/ ms/ *.json
└── schemas/                     zod form schemas
```

- Only `features/*/api.ts` calls the client; it holds query keys and hooks (no DOM APIs).
- `routes/` imports `features/`; features import `components/`, `lib/`; never another feature's components.

## 4. Routes

| Area | Route | Phase |
|---|---|---|
| Auth | `/login` `/signup` `/verify-email` `/forgot-password` `/reset-password` | W1 |
| Onboarding | `/onboarding` | W1 |
| For You (logo) | `/` | W2 |
| Explore | `/explore?cat=&area=&from=&to=&price=` | W2 |
| Search | `/search?q=` | W2 |
| Activity and public share preview | `/a/:slug`; `/share/activity/:slug` | W2, W3 |
| Host manage | `/a/:slug/manage` | W3 |
| Create (page), edit | `/create`, `/a/:slug/edit` | W3 |
| Chat | `/chat`, `/chat/:slug` | W4 |
| Notifications | `/notifications` | W5 |
| Calendar | `/calendar?view=&date=` | W5 |
| Profile (share URL) | `/u/:username?tab=groups|history|stats`, `/u/:username/edit` | W6 |
| History | `/history?filter=` | W6 |
| Settings (page) | `/settings`, `/settings/account|dashboard|appearance|security|language` | W1 to W7 |
| Check-in | `/checkin/:token` | W8 |
| Admin | `/admin/*` (admin or researcher) | W8 |
| Service status (operations page) | `/status` | existing (kept in T-W1.01) |

Public: auth pages, `/a/:slug`, `/u/:username`, `/checkin/:token` (redirects to login), `/status`
(operations page, no sign-in).

Existing console mapping: activity draft form -> the `/create` page; organiser list ->
Profile/History "Hosting"; roster, edit, attendance verification -> `/a/:slug/manage`;
map venue picker -> removed (area + venue fields).

## 5. State and data

- Query keys `[feature, entity, params]`, only in `api.ts`. Cursor lists via `useInfiniteQuery`.
- RSVP is never optimistic. Optimistic only: mute, mark read, category reorder, theme and language
  (rolled back on failure), chat pending bubble (`client_message_id`).
- Theme and language: `GET/PATCH /users/me/settings` is the source of truth; a copy in local
  storage (`lib/display.ts`, cleared on sign-out) lets `public/theme-init.js`, a same-origin script
  in `index.html`, set them before the first paint (T-W1.07).
- Invalidate on RSVP change: activity detail, lists, calendar, chats. On activity edit: detail,
  calendar, chat header.
- Role and actions (T-W3.02): `ActivityView.viewer` from the API; `useViewerRole` only reshapes
  it, and a button shows only for an action the server listed. Join and accept send one
  `Idempotency-Key` per attempt (`crypto.randomUUID()`), reused only after no clear answer.
- Activity page place state (T-W3.02): one bottom bar after the refined-mono Detail footer. Desktop:
  below the content, full width. Phone: fixed above the bottom nav, clear of the safe area; the
  host's bar stays in the page. The side panel holds information only.
- Results and errors are toasts (`components/ui/toast.tsx` on sonner): success `role="status"`,
  error `role="alert"`, focus never moves. Busy buttons use `aria-disabled`, not `disabled`, so
  focus is not dropped mid-request.
- Join attribution: cards open `/a/:slug` with history state `{source, impressionId}` (For You,
  Explore, Search); without state the join sends `other`. Never in the URL, never logged.
- Impressions: discovery cards report view (50% visible 1 s) and click in batches to
  `POST /recommendations/events`. Explore tabs and search are not impressions.

## 6. Auth

Keep the T-2.03 implementation. httpOnly cookies, CSRF header on writes, Origin check, single-flight
refresh on 401, then `/login?next=`. `EMAIL_NOT_VERIFIED` routes to `/verify-email`. MFA (W7):
`MFA_REQUIRED` adds a code step. Guards: `RequireAuth`, `RequireRole('admin'|'researcher')`.

## 7. Realtime

- One socket per tab: `POST /ws-tickets` then `wss://<host>/ws/me?ticket=` (system_design §9.4).
- Events patch Query caches; after reconnect (backoff 1 to 30 s, jitter) refetch
  `messages?after=<last id>` per open chat. REST history is authoritative.
- Send via `POST /activities/{id}/messages`. Read via `POST /activities/{id}/chat/read`
  (visible and focused, debounced 1 s). Mute via `PUT /activities/{id}/chat/mute`.
- `CHAT_NOT_ALLOWED` or a dropped activity: leave the room, go to `/chat`.
- Plain text only (INV-22); system messages render from `system_code` + i18n.

## 8. Layout and tokens

- Layout and information structure follow `docs/design/refs/sample/LAYOUT.md` (approved sample);
  colours and materials follow `docs/design/ui-spec.md` and the tokens below.
- Shell, >= 1280: floating glass sidebar about 260 px: the text wordmark "GatherX" (no icon,
  never translated, D-14); 8 items (For You, Explore,
  Notifications, Chat, History, Calendar, Profile, Settings); a Create button; an account card at
  the bottom (avatar, name, @username). Content max 1200 px; right rail at >= 1280.
- 768 to 1279: icon rail 80 px with the same 8 items and Create.
- < 768: bottom bar with 5 items (For You, Explore, Create, Chat, Notifications); Profile, History,
  Calendar, Settings and Sign out open from the avatar at the top left (as X does).
- Grid: `repeat(auto-fill, minmax(220px, 1fr))`, gap 20.
- Tokens (`styles/tokens.css`):

| Group | Values |
|---|---|
| Palette (D-14) | Monochrome: black, white, off-white. No accent colour; `primary` is near-black in light and near-white in dark. Only success, warning, danger and the covers carry hue (a test keeps every other colour token at HSL saturation <= 6%) |
| Light | bg #F5F5F5, surface #FFFFFF, surface-muted #ECECEC, border #D4D4D4, text #111111, text-muted #595959, primary #111111, primary-fg #FFFFFF, primary-soft #E8E8E8, success #166534, warning #92400E, danger #B91C1C |
| Dark | bg #0A0A0A, surface #171717, surface-muted #222222, border #383838, text #F2F2F2, text-muted #A3A3A3, primary #F2F2F2, primary-fg #111111, primary-soft #2A2A2A, success #4ADE80, warning #FBBF24, danger #F87171 |
| Glass (ui-spec §4) | light rgba(255,255,255,0.72), dark rgba(23,23,23,0.72); blur 20 px, saturate 145%; thin edge and inset highlight; solid fallback without `backdrop-filter` or with reduced transparency |
| Edges | Cards and pages are close in tone (white on off-white), so cards keep a 1 px `border` (tested at >= 1.3:1 against bg and surface). Links are underlined (colour alone does not mark them) |
| Shadow | control: one light shadow; float: inset highlight + 0 2px 6px + 0 12px 28px (ui-spec §4) |
| Category covers | 8 low-saturation bg/fg pairs per theme, 4.5:1, keyed by `cover_color_key` + lucide icon. A cover colour never identifies a category alone: cards always show the category icon and name |
| Radius | 8, 12, 16, 24, 28 (large phone sheets), full (pills) |
| Spacing | 4 px grid: 4 8 12 16 20 24 32 48 64 |
| Type | Inter UI, Space Grotesk display, system CJK fallback (PingFang SC, Noto Sans CJK SC, Microsoft YaHei); sizes 12 13 14 15 17 20 24 30 36; weights 400 to 700 |
| Motion | hover 120, press 80, release 160, menu enter 220, exit 140 ms; enter cubic-bezier(0.2,0.8,0.2,1), exit cubic-bezier(0.4,0,1,1); none with reduced motion (ui-spec §5) |
| Values | monochrome set in T-W1.09 (D-14); final once the owner confirms them on `/dev/ui` |

## 9. Polish checklist (every screen)

- 4 px spacing only; one primary button per view; tokens only, no raw hex.
- Hover, focus-visible, active, disabled, loading for every control.
- Skeletons; empty state with one action; error state with Retry; no layout shift.
- Contrast 4.5:1 light and dark; touch targets 44 px; works at 375 px and 1440 px.
- All strings translated; long ms and zh-CN strings fit.

## 10. Key components

- **ActivityCard**: 16:10 cover (category color + icon), PriceBadge (FREE or RM 12), slots `6/8`,
  start time; name (2 lines) and date below. Whole card links to `/a/:slug`. The category icon and
  name are always shown with the cover (covers are low-saturation tints, D-14).
- **ListGroup / ListRow** (`components/ui/list-group.tsx`, T-W1.09; look of
  `docs/design/refs/sample/glass-list.png`): a glass group with a large radius; each row has a
  leading icon, label, optional trailing secondary value and chevron; separators start at the
  label, not under the icon; link, button and disabled rows. Used for menus and settings lists.
- **Create page** (`/create`, T-W3.01; was CreateActivityDialog): the form with a live card
  preview beside it from 1024 px, or in a sheet below. Sections: the idea (name 3 to 80, category,
  level 1 to 5, description <= 1000); a time and a place (Malaysia time, end <= 12 h, start >= 1 h
  ahead, area, venue name with the caller's own venues suggested, address); spots and fee (2 to 100,
  minimum, waitlist 0 to 50 default 10, I will play = `host_plays` ticked by default, Free or Paid
  RM 1 to 500 as `fee_minor_units`, payment note). Public only for now; no Visibility section. The
  form is kept on the device per account as you type. Review opens a summary sheet; Publish
  creates the draft and publishes it in one action, and success opens `/a/:slug`.
- **Settings page** (`/settings/:section`, owner 2026-12-16; was SettingsDialog): section nav
  beside the section from 768 px; on phone `/settings` lists the sections and each opens its own
  screen with a way back. Account (home area in T-W1.07; info, username, email, password,
  deactivate later), Dashboard, Appearance, Security and privacy (MFA, sessions, visibility),
  Language. A section appears with the task that builds it.
- **ChatRoom**: pinned activity strip (date, place, price, reminder); info panel Add, Mute,
  Remind, Leave activity. The composer can start a poll (question, 2 to 6 options, optional
  deadline).
- **PollCard** (ADR 0011): a `kind: poll` message; a radio group of options with the count as
  text and a bar (the bar is hidden from screen readers), the viewer's vote marked, the total and
  the deadline in Malaysia time; vote, change or withdraw until it closes; plain text only
  (INV-22); live through `chat.poll_updated` (counts, applied only when its `revision` is newer
  than the one held). At the deadline the card reads the room again instead of trusting the
  device clock. Never shows who voted for what.
- **GearList** (ADR 0011): on the activity page for members, and as an optional section of the
  create page and the manage page for the host. Personal items with the viewer's own tick;
  shared items with Claim or the claimant's name; progress "ticked x of y".
- **BadgeWall** (ADR 0011): profile section of earned badges (total 1, 5, 10, 25, 50; per category
  5, 20); locked badges and progress only on the user's own profile.

## 11. Share links

| Link | Logged out | Logged in, not joined |
|---|---|---|
| `/share/activity/{slug}` | Title, category, time, area, price and occupancy for public or unlisted activities | Same preview, with a link to the signed-in activity |
| `/share/activity/{slug}#invite=<token>` | Generic for invite-only activities, with sign-in and registration | Generic preview, with access via the authenticated invitation |
| `/u/{username}` (W6) | Per profile visibility | Full public profile |

FastAPI serves the same Open Graph HTML to crawlers and browsers. A static script hands off
to the SPA at `/a/{slug}?preview=share`. Unlisted and generic HTML carry `noindex`. Vite proxies
`/share/` in development. The production proxy and a live preview test belong to T-W8.06.
Static product images are in `public/og/`. The preview API uses the same metadata allowlist
for guests, hosts and members (INV-20, D-08). The browser counts each interactive share entry by
day using the nil-ref bucket or an explicit valid ref. Share buttons and QR codes use clean URLs.

The browser carries the activity link through registration, sign-in and onboarding and sends
`source=share_link` on RSVP. Invitation secrets stay in sessionStorage for one hour from capture.
Preview binds the secret to the account. RSVP success, sign-out, an account change or the original
deadline clears it. Both share and direct activity links support the invitation fragment, and the
SPA removes it before authentication. The fragment never becomes a query parameter.

## 12. Notifications, reminders, calendar

- In-app list `GET /notifications`; badge from `notification.created`.
- Email from outbox and `scheduled_tasks`; confirmation attaches `GET /activities/{id}/ics` and a
  Google Calendar link.
- Standard T-24h and T-2h always sent (INV-24). Extra reminders 30, 60, 180 min per RSVP
  (`PUT /rsvps/{id}/reminders`), defaults in settings. Mute affects only chat (INV-25).
- Calendar: FullCalendar from `GET /users/me/rsvps` + hosted activities; colors joined, hosting,
  waitlist, offer.

## 13. Media

Account settings sends one JPEG, PNG or WebP to `POST /users/me/avatar|banner` (1 MiB for avatars,
2 MiB for banners). The server fits the first frame to 400×400 or 1500×500 and re-encodes it as
WebP without metadata. Interactive cropping belongs to T-W6.03. Under ADR 0023,
`/media/<kind>/<uuid>.webp` checks current profile visibility before serving content or an
ETag match. Authorized images use `Cache-Control: private, no-cache` and `nosniff`.

## 14. Budgets and security

- Static entry JS gzip: 225 kB warning, 250 kB hard limit (`frontend/web/scripts/check-bundle.mjs`); lazy: FullCalendar, ECharts, react-easy-crop, `/admin`. LCP < 2.5 s.
- axe: zero serious violations per route.
- CSP `default-src 'self'; img-src 'self' data: blob:; connect-src 'self' wss:; frame-ancestors 'none'`;
  HSTS, nosniff, strict-origin-when-cross-origin.
- No `dangerouslySetInnerHTML`. Public pages never call member-only endpoints.

## 15. Testing

| Level | Tool | Minimum |
|---|---|---|
| Component | Vitest + Testing Library + MSW | happy, validation, server error, empty |
| Contract | `make gen-client` diff in CI | client matches OpenAPI |
| E2E | Playwright against `make dev` | each phase exit in web-roadmap |
| A11y | axe in Playwright | every route |
| Backend | pytest | authz per role (anonymous, non-member, waitlisted, member, host, admin), INV-19 to INV-25 |
