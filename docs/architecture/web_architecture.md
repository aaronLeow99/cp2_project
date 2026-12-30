# Web architecture

How `frontend/web` is built. Backend rules, data and invariants: `system_design.md`.
API names follow system_design §9.3 exactly; do not invent endpoints. Decision: ADR 0010.

## 1. Principles

1. Server is the source of truth; the client never decides capacity, waitlist or permissions.
2. Refactor the existing console; keep its working auth, API wrapper and pages, move and restyle them.
3. URL holds filters, tabs, dates and modals. Every screen is linkable.
4. Non-DOM code stays reusable for the Android rebuild (`frontend/shared/`).
5. Accessible and translated from the first commit (WCAG 2.2 AA; en, zh-CN, ms).

## 2. Stack

| Concern | Choice |
|---|---|
| Build | Vite, React 19, TypeScript strict |
| Routing | React Router data router, modal routes (background location) |
| Components | shadcn/ui on Radix (Dialog, DropdownMenu, Popover, ContextMenu, Tooltip, Tabs) |
| Styling | Tailwind CSS v4 + CSS variable tokens |
| Icons, toasts | coolicons Duotone as local components (navigation, categories), lucide-react (small utility icons), sonner |
| Server state | TanStack Query v5 |
| UI state | React state and context; no store library |
| API client | openapi-typescript + openapi-fetch (generated) |
| Forms | React Hook Form + zod (`frontend/shared/schemas`) |
| Calendar page | `fullcalendar` 7.2.0 (MIT standard DayGrid and TimeGrid) and its required `temporal-polyfill` 1.0.9 (MIT), lazy-loaded on `/calendar`. Version 7 supplies standalone CSS. Version 6 injects styles at runtime and requires a CSP nonce. |
| Date and time input | the browser's own `date` and `time` fields |
| Charts | Own SVG components (heatmap, radar); no chart library |
| Long lists | react-virtuoso |
| Dates | `Intl` and @date-fns/tz (store UTC, show user zone, default Asia/Kuala_Lumpur) |
| i18n | i18next + react-i18next, JSON in `frontend/shared/i18n` |
| QR | qrcode.react |
| Image crop | react-easy-crop (server re-encodes, INV-23) |
| Fonts | @fontsource Inter (self-hosted); Chinese uses the system CJK font. Inter only |
| Realtime | native WebSocket wrapper in `features/realtime` |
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
    │   ├── auth/  onboarding/  recommend/  activities/  create/  manage/  photo/  rsvp/  teams/
    │   ├── invites/  share/  chat/  gear/  notifications/  calendar/  history/  profile/  settings/
    │   ├── realtime/  status/  devtools/
    │   └── <feature>/ api.ts  components/  hooks/   (*.test.tsx next to code)
    ├── components/
    │   ├── ui/                  shadcn primitives (styled by tokens)
    │   ├── icons/               coolicons.tsx (coolicons Duotone, MIT notice beside it)
    │   └── common/              ActivityCard, ActivityMenu, ActivityPhoto, ImageCropper, LevelBadge, StarField, Waiting
    ├── lib/                     api.ts (client, CSRF, refresh), i18n.ts, time.ts, photo.ts, errors.ts
    └── styles/                  tokens.css, globals.css, aurora.css
frontend/shared/
├── api-client/                  generated
├── i18n/                        en/ zh-CN/ ms/ *.json
└── schemas/                     zod form schemas and team rules (tests beside them, run by web)
```

- Only `features/*/api.ts` calls the client; it holds query keys and hooks (no DOM APIs).
- `routes/` imports `features/`; features import `components/`, `lib/`; never another feature's components.

## 4. Routes

| Area | Route | Phase |
|---|---|---|
| Auth | `/login` `/signup` `/verify-email` `/forgot-password` `/reset-password` | W1 |
| Onboarding | `/onboarding` | W1 |
| Home (logo; renamed from For You in #102/#109) | `/` | W2, #102/#109 |
| Explore | `/explore?q=&cat=&from=&to=&level=&...` (`area` removed for the browse region in #106/#109; `q` and filters built in #102/#109) | W2, #102/#109 |
| Search | `/search?q=` (redirects to `/explore?q=`, built in #102/#109) | W2, #102/#109 |
| Activity and public share preview | `/a/:slug`; `/share/activity/:slug`. From a card in a list, `/a/:slug` opens as the activity panel over the list (history state marks it); a direct link or a refresh renders the full page (built in #101/#109) | W2, W3, #101/#109 |
| Host manage | `/a/:slug/manage` | W3 |
| Create (page), edit | `/create`, `/a/:slug/edit` | W3 |
| Chat | `/chat`, `/chat/:slug` | W4 |
| Notifications | `/notifications` | W5 |
| Calendar | `/calendar?view=&date=` | W5 |
| Profile (share URL) | `/u/:username?tab=groups|history`, `/u/:username/edit` (no Stats tab since PR 5: the charts sit under the header; `?tab=stats` still opens the profile) | W6 |
| History | `/history?filter=` | W6 |
| Settings (page) | `/settings`, `/settings/:section?/:item?` (#112) | W1 to W7, #112 |
| Check-in | `/checkin/:token` | W8 |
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
- Built (D-39: #95, #101, #102, #109): the activity panel shows the list's cached card data first; seats, the viewer's
  place and Join come only from `GET /activities/{id}`. Hover or focus reads route code and
  translations ahead, never data; data is read on press. Filter changes keep the previous results
  (`placeholderData`) until the new ones arrive. Waiting states follow ui-spec 9.3.
- Browse region (ADR 0027, built in #97, #106/#109): `GET/PATCH /users/me/settings`, read by Home and Explore;
  never in the URL.
- Windows (dialogs and sheets) open with `useOverlay` (`src/lib/overlay-history.ts`), so Back closes
  them; lint refuses one without it. The ids of the open windows are in the history state. With
  `param` a window is also in the address and opens again after a reload; without it, its entry is
  left before the app starts. `<OverlayGuard dirty busy />` inside a window asks about unsaved input
  and holds the window while it works. Which window does what: ui-spec 6.1.

## 6. Auth

Keep the T-2.03 implementation. httpOnly cookies, CSRF header on writes, Origin check, single-flight
refresh on 401, then `/login?next=`. `EMAIL_NOT_VERIFIED` routes to `/verify-email`. MFA (W7):
`MFA_REQUIRED` adds a code step. Guards: `RequireAuth`, `RequireOnboarded`. There are no account
roles (ADR 0026); PR 3 removed `RequireRole`.

## 7. Realtime

- One socket per tab: `POST /ws-tickets` then `wss://<host>/ws/me?ticket=` (system_design §9.4).
- Events patch Query caches; after reconnect (backoff 1 to 30 s, jitter) refetch
  `messages?after=<last id>` per open chat. REST history is authoritative.
- Send via `POST /activities/{id}/messages`. Read via `POST /activities/{id}/chat/read`
  (visible and focused, debounced 1 s). Mute via `PUT /activities/{id}/chat/mute`.
- `CHAT_NOT_ALLOWED` or a dropped activity: leave the room, go to `/chat`.
- Plain text only (INV-22); system messages render from `system_code` + i18n.

## 8. Layout and tokens

- UI rules for the web and the Android app are in `docs/design/ui-spec.md`; it wins over this file
  for anything visual. Page structure is in `docs/design/refs/LAYOUT.md` (Web part).
- Shell: sidebar from 1280 px, icon rail from 768 px, top bar and five-item bottom bar below
  (LAYOUT.md, ui-spec.md section 2). Content max 1200 px; right rail from 1280 px.
- Grid: `repeat(auto-fill, minmax(220px, 1fr))`, gap 20.
- Token values live only in `styles/tokens.css`, specified by ui-spec.md section 3, which
  also maps its colour names to the names in the code.
  The tests in `styles/tokens.test.ts` keep the contrast, border and neutrality rules.

## 9. Polish checklist (every screen)

- 4 px spacing only; one primary button per view; tokens only, no raw hex.
- Hover, focus-visible, active, disabled, loading for every control.
- Skeletons; empty state with one action; error state with Retry; no layout shift.
- Contrast 4.5:1 light and dark; touch targets 44 px; works at 375 px and 1440 px.
- All strings translated; long ms and zh-CN strings fit.

## 10. Key components

- **ActivityCard**: a 16:9 photo banner (the host's photo, or a placeholder generated from the
  activity id: `ActivityPhoto`, also in the panel and on the activity page) with a 2 px level-gold
  line, then the info area:
  category icon and name, start, name (2 lines), area and price (Free or RM 12), the level tag and
  the seats `6/8`. Whole card links to `/a/:slug`. Visual rules: ui-spec.md section 7.2 (D-32).
  Built in look PR 2 with the placeholder; `ActivityCardFace` is the same card in the Create preview.
  Hover, focus and press light: `styles/aurora.css` and `lib/pointer-light.ts` (ui-spec 3.7).
- **ListGroup / ListRow** (`components/ui/list-group.tsx`, T-W1.09): as ui-spec.md section 6.2.
  Used for menus and settings lists.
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
  screen with a way back. Sections: Account, Appearance, Privacy, Language, Notifications
  (LAYOUT.md). A section appears with the task that builds it.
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
- **ActivityStats** (PR 5, `features/profile/components/ProfileCharts.tsx`): the heatmap and radar
  under the profile header (ui-spec ActivityStats). BadgeWall was removed by ADR 0026 (PR 4).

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
The share button copies the link and shows "Link copied" everywhere on the web (activity panel
and card menu in #101/#109; full activity page and chat details panel in #125, which removed
`ShareDialog`; D-39).

The browser carries the activity link through registration, sign-in and onboarding and sends
`source=share_link` on RSVP. Invitation secrets stay in sessionStorage for one hour from capture.
Preview binds the secret to the account. RSVP success, sign-out, an account change or the original
deadline clears it. Both share and direct activity links support the invitation fragment, and the
SPA removes it before authentication. The fragment never becomes a query parameter.

## 12. Notifications, reminders, calendar

- In-app list `GET /notifications`; badge from `notification.created`.
- Email from outbox and `scheduled_tasks`: only the T-24h reminder and the reminders a person set
  (owner, 2026-12-30, ADR 0022 addendum). No email has an attachment; the activity page offers
  `GET /activities/{id}/ics` and a Google Calendar link.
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

An activity's photo (ADR 0031) is chosen in `features/photo` and saved apart from the activity's other
details. The browser cuts the chosen part (`lib/photo.ts`, at most 1600×900, as JPEG because Safari
cannot write WebP) and sends only that to `POST /activities/{id}/cover`, so the server's 5 MiB limit
is about the part and not about the original, which may be 20 MB. A change of the photo raises the
activity's version: the edit form goes on from the newer version when its own fields are the same.

On Create the part stays in the page's memory until Publish (`features/create/photo-step.ts`): create
the draft, send the photo, publish with the version from the upload's answer. The device's draft
keeps only that a photo was chosen, the address of the one the server has, and whether one was sent
without an answer. After 60 s the request is cancelled. Then the activity is read, and the photo has
arrived only if its address is another one than before. The API can still save a cancelled photo for
some seconds (it may wait 15 s for its turn), so publishing without the photo, or with another one,
first waits until 20 s after the request ended. If the version is refused all the same, the activity
is read again, an unwanted photo removed, and the publish repeated; the draft is never created twice.

## 14. Budgets and security

- Static entry JS gzip: 225 kB warning, 250 kB hard limit (`frontend/web/scripts/check-bundle.mjs`); lazy: FullCalendar, react-easy-crop. LCP < 2.5 s.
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
| Backend | pytest | authz per relation (anonymous, signed-in non-member, waitlisted, member, host), INV-19 to INV-25 |

### Real-stack journeys

`frontend/web/e2e-real/` runs against the real API, not in CI. Use an empty local database named `gatherx_w3_exit_*` with
the extensions of `database/init/`, and Mailpit with relay off (`MAILPIT_API_URL` if its port is not 8025). Give the same
`DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `WEB_ORIGIN=http://localhost:5173` and SMTP settings to the API and the tests.

```sh
uv run --project backend --locked alembic -c backend/alembic.ini upgrade head
uv run --project backend --locked uvicorn gatherx.main:app --host 127.0.0.1 --port 8000
pnpm --filter web exec playwright test --config playwright.real.config.ts     # second terminal; starts Vite itself
```
