# Web roadmap (W0 to W8, then A1)

Scope and acceptance of web tasks. Status lives in PLAN.md. Design: `system_design.md` v3.1,
`web_architecture.md`. Why: ADR 0010, ADR 0011 (badges, gear checklist, polls), ADR 0026 (one
user type, broad categories, levels, no badges; it supersedes parts of done tasks below, which keep
their original acceptance with a note). ADR 0027, ADR 0028 and the UI decisions of 2026-12-24
(PLAN.md D-37 to D-40, ui-spec 2.2) also change done work: the onboarding region, the home area,
For You and its sections, `/search`, the share dialog and the Settings sections. The rows of done
tasks (T-W1.06, T-W2.02 to T-W2.05, T-W3.05) record what was built; the new scope is
**Approved, not built** and is planned in the D-40 steps.

## Rules

- **Refactor, do not restart.** The backend (Phases 2 to 5) and the web console (T-2.03, T-3.03,
  T-4.06, T-5.04) exist. Each task names what it reuses. Move and restyle existing web code;
  rewrite only what conflicts with the design (the map venue picker).
- Backend changes are additive; the frozen Android app must keep working.
- One Alembic revision per task that changes schema.
- Done = AGENTS.md + web_architecture §9 checklist + the phase exit test.
- SIDE research tasks must be done before the W8 task that needs them.

## W0 Contract (0.5 week)

| ID | Task | Acceptance |
|---|---|---|
| T-W0.01 | Install docs | Overwrite set committed (`AGENTS.md`, `PLAN.md`, `README.md`, `system_design.md`, `web_architecture.md`, `web-roadmap.md`, `docs/adr/0010-*.md`, `frontend/web/AGENTS.md`). Owner pushes current local work to a branch first |
| T-W0.02 | Baseline audit | `docs/plans/t-w0.02.md`: existing web routes/components with their new route (web_architecture §4), existing endpoints and migrations, gaps vs §6 and §9. R05 checked |
| T-W0.03 | Regions and categories | Migration: `regions`; categories `is_pilot`, `icon`, `cover_color_key`, `sort_order`, `is_active`; `venues.area_id` (added nullable, existing venues backfilled to the nearest area centroid with PostGIS, then `NOT NULL`), `venues.location` nullable, `UNIQUE(area_id, lower(name))`. Seeds (KL, Selangor areas with centroids; 12 categories, pilot = futsal, badminton, board games; codes lowercase-hyphen, display names in i18n). Seed data fixed forever in 0010 (`database/seeds/0010_*.sql`); later changes = new seed file + new migration. `GET /regions`, `GET /categories`. Note: PR 5 replaces the categories with twelve broad ones, pilots Sports and Tabletop Games (ADR 0026) |
| T-W0.04 | Web toolchain | Pre-approved deps installed; Vitest, Testing Library, MSW, Playwright, axe, ESLint, Prettier; `pnpm --filter web test|lint|e2e`; web job in CI. Web lint guardrails (`docs/agent-audit.md`): ESLint rules for the web boundaries and banned patterns, messages in the form `<what is banned>. Root cause: ... Fix: ...`; no inline disable comments (exceptions only by file-scoped config) |
| T-W0.06 | Agent guardrails (before W1), reduced scope | `make test` and `make test-backend` run with `GATHERX_RUN_INTEGRATION=1` by default; in CI a skipped integration test fails the job. The rest of the original scope moved to other tasks (PLAN.md Known issues): import-linter boundaries T-W1.10 (moved from T-W1.05 by the owner, 2026-12-11), f-string SQL review T-W7.05, root `package.json` scripts T-W1.01, WebSocket polling T-W4.02 |
| T-W0.05 | Backend alignment (before W1) | `activities.schedule_version` (default 1, +1 only when `time_range` or venue changes; reuse an equivalent existing field if T-5.02 has one). Reminder and `label_finalise` idempotency keys hold `rsvp_id`, kind, `schedule_version` (user reminders add the offset): if the code already holds them in another format, the code wins and §10.2 plus one line in ADR 0010 Consequences change; if `schedule_version` is missing, the code changes. Re-join (same `rsvp_id`): on key conflict a `cancelled` task returns to `pending` with `attempts`, `last_error`, `locked_until`, `next_attempt_at`, `processed_at` cleared; `pending`/`retry_pending` only update `due_at`; `processing`, `succeeded`, `failed` untouched. §6.2 (bump on `time_range` or venue change, as §7.2) and §10.2 (`label_finalise` key `v{schedule_version}`) updated, one line each in ADR 0010 Consequences. Tests: after a time change the old task is cancelled, a new one is created, nothing is sent twice; T-24h sent, cancel, re-join: T-24h not sent again, T-2h sent. Current key state recorded in `t-w0.02.md` |

Exit: Codex can name the next task and every reused module from the repo alone.

## W1 Foundation and auth (1.5 weeks)

| ID | Task | Reuse | Acceptance |
|---|---|---|---|
| T-W1.01 | Restructure web | all existing web code | Folder structure of `frontend/web/AGENTS.md`; existing pages still work after the move; no behaviour change; the `LEGACY` exemption list (`frontend/web/eslint.config.js`, documented in `t-w0.04.md`) is empty and all 6 files pass the lint rules |
| T-W1.02 | Design system | | `tokens.css` light and dark, Tailwind mapped, shadcn base components, `/dev/ui` (dev only) |
| T-W1.03 | i18n and time | | i18next with `frontend/shared/i18n` (en, zh-CN, ms); `lib/time.ts`; test fails on hard-coded UI strings |
| T-W1.04 | App shell | route guards from T-2.03 | Sidebar, rail, bottom bar per web_architecture §8; `RequireAuth`, `RequireRole` (admin, researcher; removed in PR 3, ADR 0026); sign-in at `/login` with a safe `next`; `/` guarded with a For You placeholder; the old organiser console is removed (D-12, owner 2026-12-10) |
| T-W1.08 | Visual language (before T-W1.05) | T-W1.02 tokens and ui primitives, T-W1.04 shell | Apply `docs/design/ui-spec.md` on the layout of `docs/design/refs/LAYOUT.md`: tokens for colour, material (blur, saturation, glass background, thin edge and highlight, three-layer shadow) and motion, light and dark, contrast tests pass; base components with hover, pressed, focus, disabled, loading; `GlassSurface`; dropdown menu, popover, tooltip, dialog, sheet in glass that scale in from the trigger; AppShell as the sample Sidebar (logo, 8 items, pages not built yet disabled with "coming soon", no unread badges yet; Create disabled until T-W3.01; account card) in floating glass; icon rail with the same 8 items; phone bottom bar with 5 items and the avatar menu, `safe-area-inset-bottom`; `/` For You placeholder on the sample Home skeleton (search, region, tabs, empty state; right rail empty state; no fake data); sign-in page as the sample Login (brand panel, form, floating "Get the app" card with QR; phone: form first, download link), no Google button, `auth.css` exemption cleared; Playwright screenshots per commit to `frontend/web/screenshots/<hash>/` (git-ignored): sign-in, shell and `/` at 375, 768, 1440 px, an open menu; light and dark. execplan: yes |
| T-W1.09 | Monochrome palette and wordmark (D-14, before T-W1.05; done; the palette is superseded by D-32 and ui-spec 2.1) | T-W1.08 tokens, primitives, shell, sign-in | Tokens black, white, off-white in light and dark (light: off-white page, white cards and glass, black primary with white text; dark reversed); no accent colour; success, warning, danger kept; 8 low-saturation cover pairs (keys unchanged); `--brand-panel` monochrome (dark in both themes, 1 px edge); contrast tests pass, plus a neutrality test (every colour token except status and covers at HSL saturation <= 6%) and a border visibility test (>= 1.3:1 against bg and surface); links underlined. GX mark removed: the text wordmark "GatherX" (`BRAND_NAME`, never translated) in the sidebar, icon rail (14 px), phone top bar and sign-in brand panel; `common:appMark` and `common:appName` deleted. `ListGroup`/`ListRow` as the glass list reference (removed 2026-12-22; now ui-spec.md section 6.2) (glass group, large radius; leading icon, label, trailing secondary value and chevron; separators start at the label; link, button and disabled rows) in the desktop account menu and the phone drawer, shown on `/dev/ui`, component tests and axe. Screenshots per commit as T-W1.08 |
| T-W1.05 | Email verification | T-2.01 auth, T-2.03 cookies/CSRF | Migration: `email_tokens`, `users.email_verified_at` (existing users backfilled to `created_at` so they are not blocked); `integrations/smtp` (Mailpit in dev) via outbox; verify, resend, forgot, reset; `EMAIL_NOT_VERIFIED` gate on create and join |
| T-W1.10 | Backend module boundaries (after T-W1.05) | T-W0.06 deferred item | import-linter as a backend dev dependency, run by `make lint-backend`, the root `lint:backend` script and CI; contracts: the system_design §5.3 dependency directions as layers (indirect arrows allowed, no cycles, no upward imports; a module reaches another only through its `service`, `schemas` or `exceptions`; `realtime` and `worker` only through `service` and `schemas`; routers only from `main`), network libraries only in `integrations`; the ADR 0011 `badges` contract is switched on by T-W6.06 when the module exists (D-17; PR 4 removes it with the module, ADR 0026); existing violations fixed or listed in PLAN.md with an owner |
| T-W1.06 | Onboarding | T-2.02 users, interests | Migration: `username`, `bio`, `home_area_id`, `user_settings`, `username_history`; `/onboarding` (username, area, interests 1 to 5); sign-in with username or email (moved from T-W1.05); reserved usernames (backend constant) answer 409 `USERNAME_TAKEN`; `frontend/shared/schemas` becomes a workspace package (zod only, no browser APIs; D-16) with the onboarding form as its first schema, and the sign-in, register, forgot-password and reset-password forms and the verify-email resend form move to React Hook Form + zod from it with the same behaviour and tests |

Order (owner, 2026-12-11): T-W1.10, T-W1.06, then W2; T-W1.07 (settings shell) moved after W2,
see the end of W2.

Exit (Playwright): sign up, verify in Mailpit, onboard: mocked-API e2e plus the backend Mailpit
smoke test in W1; the same flow on the real stack in T-W8.07 (owner, 2026-12-11). (Switching theme and language and
reloading `/settings/appearance` moved to the T-W1.07 exit.)

## W2 Discovery (1.5 weeks)

Order (owner, 2026-12-11): T-W2.01, T-W2.02, T-W2.03, T-W2.06, T-W2.04, T-W2.05.

| ID | Task | Reuse | Acceptance |
|---|---|---|---|
| T-W2.01 | Activity read API | T-3.02 search | Add filters area (incl. children), price, `q` (pg_trgm), public only; `public_slug` (migration + backfill), lookup by slug (`GET /activities/{id}` only; other `{id}` endpoints when the web needs them); `confirmed_count`, `waitlist_count`; limited view for non-members (INV-20: null address and numeric area-centroid coordinates for anyone who is not the host or a confirmed or offered participant). Also: `regions` module (ADR 0012), FieldError and AuthLayout move to shared places, existing routes lazy-loaded with a CI bundle check (initial JS < 250 kB gzip), dev-only demo seed (`make seed-demo`) |
| T-W2.02 | For You ranking | | `user_category_prefs` and `PUT /users/me/category-prefs` (moved from T-W2.04 by the owner, 2026-12-11; 1 to 3 explicit pins; default pins = the first 3 onboarding interests, pilot categories first, then catalogue order; "pilot categories first" superseded by ADR 0026); `GET /recommendations` behind `Ranker`; v0 = soonest public in pinned categories and home area, no randomisation; impressions and `POST /recommendations/events` (§11.2); per request the candidate snapshot (up to 200 with point-in-time features, v0 score and rank, total count), `ranker_version`, config hash; research consent withdrawal deletes the user's recommendation data (ADR 0014); no runtime join attribution |
| T-W2.03 | Cards and For You page | | ActivityCard (§10 of web_architecture), search bar, area picker, tabs, category rows, skeleton, empty, error. ActivityCard always shows the category icon and name with the cover (the low-saturation cover colour never identifies a category alone, D-14; the cover becomes the photo banner of ui-spec 2.1, D-32); also: `GET /users/me/category-prefs` (effective 1 to 3 pins with `is_default`, moved from T-W2.04 by the owner, 2026-12-11), §11.1 exclusion of hosted and joined activities (`chronological-v1`), `GET /users/me/rsvps?upcoming=true` for the right rail (next 3), "Full" with the waitlist count on full cards, ActivityCard in `/dev/ui`; "See all" hidden until T-W2.04; search stays disabled and the region chip shows the home area until T-W2.05 |
| T-W2.07 | Hardening | T-W2.03 | ADR 0015 and L1 with one deadlock retry; plain attendance read; consent-gated recommendations and 10-minute reuse (0017); independent email drain on the existing worker; daily infrastructure cleanup; location precision; isolated For You error state. PostgreSQL, worker and web regressions. execplan: yes |
| T-W2.06 | Activity page | T-3.02 detail | `/a/:slug` view: time, area, venue (address and Maps link for members only), price, slots, waitlist, host |
| T-W2.04 | Explore | T-2.02 interests, T-W2.02 category prefs | uses `GET /users/me/category-prefs` (built in T-W2.03); shows "See all" on For You sections; 3 pinned tabs (pins from T-W2.02's `user_category_prefs`), `+` dialog, dnd-kit reorder (keyboard); filters in URL |
| T-W2.05 | Search and area filter | | `/search?q=` (titles only, start-time order); state then area picker from `/regions` on Explore and Search only (For You keeps the home area read-only until T-W1.07); default home area. "Use my location" moved to the PLAN.md backlog (owner, 2026-12-16). On phone the area chip shows only the area name (for example Petaling Jaya), with the full name in `aria-label` (owner, 2026-12-16) |

Exit: filter Badminton in Petaling Jaya this weekend, open an activity, reload keeps filters.

### After W2: T-W1.07 (moved from W1 by the owner, 2026-12-11; ID kept)

No W2 task needs it: W2 uses the home area and `user_settings` table from T-W1.06; theme and
language follow the OS and browser until T-W1.07 stores them.

| ID | Task | Reuse | Acceptance |
|---|---|---|---|
| T-W1.07 | Settings shell | | (login QR moved to T-W1.08) `/settings/:section` page (owner, 2026-12-16; was a modal); Appearance and Language saved to `user_settings`; For You's area label on phone shows only the area name (for example Petaling Jaya), with the full name in `aria-label` (owner, 2026-12-16) |

Exit (Playwright): switch theme and language, reload `/settings/appearance`.

## W3 Create, RSVP, share (2.5 weeks)

| ID | Task | Reuse | Acceptance |
|---|---|---|---|
| T-W3.01 | Create dialog | T-3.02 create + publish, T-3.03 form | One UI action = create then publish; migration `visibility`, `payment_note`, `rsvps.is_organiser`; `GET /activities` and `GET /recommendations` list only `visibility = 'public'` (T-W2.01 lists every published activity until this column exists); `host_plays`; first commit removes the backend account-role checks and checks "is the activity's creator" instead (D-12), in: create, `PATCH`/publish/cancel, `require_roster_access`, draft visibility, `mine=true`, WebSocket host access; the create gate is a verified email, or "signed in" if T-W1.05 email verification is not done yet (then a PLAN.md todo); checkin `source = "organiser"` stays; additive, Android requests keep working; each place gets integration tests proving non-creator 403, creator allowed, a new user without the `organiser` role can create; area + venue fields replace the map picker; `GET /venues?area_id=`, `POST /venues` (Web and Android reuse a case-insensitive name in the area only for the same creator; otherwise create a separate venue); local draft; zod rules in `shared/schemas`; the create page has exactly three location fields: area (dropdown from `GET /regions`), venue name, address, and never shows coordinates; the `/organiser` route and the sign-in page's "Manage activities" button were already removed in T-W1.04; venue decisions below |
| T-W3.02 | RSVP on activity page | T-4.02 to T-4.05 | Join, waitlist, cancel (confirm), offer banner with countdown, accept; never optimistic; error codes mapped. The join request gets an optional `source` (`for_you`, `explore`, `search`, `share_link`, `other`; additive), stored with the RSVP or its history row, for offline RQ1 attribution (ADR 0014). Accept an optional nullable `impression_id` and save it only for the same user and activity. Test parallel duplicate joins with different keys, join versus host cancellation, and simultaneous leaves with ordered promotion. `ActivityView` returns the current user's role and allowed actions (additive), and the web uses them instead of the interim client-side check from T-W2.06. |
| T-W3.03 | Host manage | T-4.06 roster, T-3.03 edit, T-5.04 verification | `/a/:slug/manage`: edit with version, cancel, roster, remove participant (`RSVP_BLOCKED_BY_ORGANISER`), `HOST_CANNOT_LEAVE`; roster and check-in verification move to a "My hosted activities" management page; the old console removed in T-W1.04 can be consulted in git history (the version before commit `618f4d5`); edit venue = `POST /venues` then `PATCH` with the new `venue_id`, which bumps `schedule_version`. Attendance verification (§7.3): open from the end until 24 h after, the deadline shown; exclude the host from the attendance verification roster; any change of an activity's host recomputes `rsvps.is_organiser` for the old and the new host (owner, 2026-12-17; no host transfer is scheduled yet); when host transfer ships, the `HOST_CANNOT_LEAVE` text (API message and `errors:activity.hostCannotLeave` in en, zh-CN and ms) mentions transfer again, since until then it only says to cancel the activity (owner, 2026-12-17); checked-in participants locked as present; everyone else marked present or absent; "mark remaining present"; corrections need a reason; stale-version errors handled; an integration test runs the whole flow on an ended activity. Verification reminders (ADR 0011): at the end the host gets an in-app notification to verify before the deadline, and one more 4 h before the deadline if anyone is still pending; same in both arms; keys `activity_id:verify_reminder:v{schedule_version}` and `activity_id:verify_last_call:v{schedule_version}`; needs T-W5.01's `in_app` channel: if T-W3.03 runs first, the reminders wait for T-W5.01 and a PLAN.md todo tracks them. execplan: yes Test capacity and time edits racing joins, plus attendance verification racing cancellation and finalisation. Before enabling venue changes, decide which address is visible in the same database snapshot as its access check. Test a venue change and seat grant with two PostgreSQL connections. Verify that venue edits and pending label finalisation agree on schedule_version. Test verification, cancellation and finalisation in competing transactions. |
| T-W3.04 | Visibility and invites | [ExecPlan](t-w3.04.md), ADR 0017 | Draft visibility is editable. Published visibility may only widen; narrowing gives 409 and widening to public shows up on the next browse and recommendation request. Hosts create, list and revoke hashed invitations. Preview is free, and the first successful confirmed or waitlisted RSVP per invite and account consumes one use. Test the authorization matrix across UUID, slug, direct RSVP and redemption, including a stale expired offer and the uniform 404. Verify login continuation and token expiry/logout cleanup with fragment links. |
| UI alignment 1 | Four findings from the Refined Mono review | Before T-W3.05. C02: five equal phone nav controls in LAYOUT order. C09: inline RSVP summary and action at 375 px, with wrapping for longer content and room to scroll past the floating bar. C04: phone search and home area share a row. C06: activity cards show the area name only (INV-20). Prototype comparisons at 375 and 1440 px in light mode. |
| T-W3.05 | Share | | ShareDialog (copy, native share, WhatsApp, Telegram, QR); /share/activity/{slug} serves Open Graph HTML and hands the browser off to the SPA via the Vite proxy. Public and unlisted share previews use a field allowlist. Invite-only, missing, cancelled and ended return generic HTML (200) and an API 404. Unlisted and generic HTML carry noindex. Tests omit addresses, coordinates, payment instructions, participants, chat and cancellation reason from all previews including the host view (INV-20, D-08). Share counts use a daily nil-ref or explicit valid ref bucket, with no IP or User-Agent. Cover signup through attributed RSVP with source=share_link and no impression in the link. Only a matching for_you impression can be stored with consent. Calendar and the production proxy are W5.04 and W8.06. |
| T-W3.06 | Core loop tests | T-4.03 | Authz matrix for every new endpoint and role; Playwright exit below |
| T-W3.07 | Gear checklist (ADR 0011) | T-W3.01 dialog, T-W3.03 manage | Migration `gear_items`, `gear_checks`, `gear_claims` (§6.11); `gear` module; `GET/POST /activities/{id}/gear`, `PATCH/DELETE .../gear/{item_id}`, `PUT/DELETE .../check` and `.../claim`; host edits in an optional section of the create dialog and on the manage page; members see personal items with their own tick and shared items with Claim or the claimant; label 1 to 60 plain-text characters, case-insensitive uniqueness, 30 total items including at most 20 shared, kind fixed; lifecycle rules, atomic create and claimant-specific rename receipts per ADR 0019; `GEAR_ALREADY_CLAIMED`; claims and ticks released when a member loses access (outbox consumer of the RSVP change); INV-19 and INV-28 tests (concurrent claims leave one claimant, non-members 403); en, zh-CN, ms; runs after T-W3.06, which keeps its number |

After T-W3.02, [W3 review fixes](fix-review-w3.md) precedes Categories, levels and pins.
Its scope includes live-offer access, private Web cache isolation, idempotent activity creation,
API error contracts and the Ruff formatting check.

Small task between T-W3.02 and T-W3.03 (owner, 2026-12-17): **Categories, levels and pins.**

- The shared Explore and For You dialog lists every active category. Select a level from 1 to 5
  to add an interest. Keep at least one interest and one to three ordered pins from the interests.
  The last pin cannot be removed until another interest is pinned. Active legacy pins without a
  level show a prompt. Saving drops unresolved legacy pins and names them in a toast.
- `PUT /users/me/categories` replaces both lists in one transaction, using the data owners in
  system design section 5.4. The legacy `PUT /users/me/interests` and
  `PUT /users/me/category-prefs` contracts remain available to Android. Onboarding keeps its 1 to 5
  interest limit. Simultaneous saves leave one complete selection and both browser tabs refresh.
- Changes to the interests, levels or pins change `params_hash` so the next For You request uses
  the new selection and creates a new snapshot for a consented user. The existing research
  consent gate applies.

T-W3.01 venue decisions (owner, 2026-12-10; replaces the cancelled "remove coordinates from the
console editor" change, because `/organiser` is replaced in this task, D-12):

1. A venue without coordinates: `VenueView` returns its area centroid as `latitude`/`longitude`,
   so the Android app needs no change. The web never uses coordinates for directions: it links a
   maps search built from the address text. Update the `RegionView` description ("centroids stay
   server-side") in the same change so it no longer contradicts `VenueView`.
2. The web creates a venue with `POST /venues`, then sends its `venue_id` to `POST /activities`.
3. Editing the venue of an activity: `POST /venues`, then `PATCH` with the new `venue_id`; this
   is T-W3.03 and bumps `schedule_version`.
4. Scope case-insensitive venue names to creator and area. Standalone and inline creation
   return the caller's existing venue on a match, ignoring the submitted address. A match owned
   by someone else has no effect. Backfill the creator from the first activity to use the venue.
5. Suggest only venues created by the caller or used in activities they hosted or participated
   in as a confirmed or offered member. Apply the same access check to a supplied venue ID
   on create or edit. An inaccessible or missing ID returns 404. Never verify a guessed address.
6. No new task id: all of this is T-W3.01 (and T-W3.03 for editing).

Exit: host creates paid activity with 2 slots; A joins; B waitlists; A cancels; B accepts offer;
logged-out browser opens share link, sees no address, signs up, lands back and joins. After the
activity ends the host verifies attendance (one checked in, one marked absent). The host adds a
personal and a shared gear item; a member ticks one and claims the other.

## W4 Group chat (2 weeks)

| ID | Task | Reuse | Acceptance |
|---|---|---|---|
| T-W4.01 | Chat API | [ExecPlan](t-w4.01.md), ADR 0020 | Migration 0026. Authenticated history and list with keyset cursors, idempotent send, read and mute. Membership and first unread boundary (INV-19). Literal plain text up to 1,000 characters (INV-22). Limit sends to 10 per 10 seconds per account and activity, and 20 per minute per account. Map 429 to localized retry guidance. Cancellation immediately makes chat read-only and posts the notice. The host and participants withdrawn with a valid seat or offer retain read access. Normal chat stays writable for seven days after scheduled end. Enforce the 30-day visibility cutoff and provide bounded purge. |
| T-W4.02 | `/ws/me` | T-5.05 hub | `POST /ws-tickets`; multiplex accessible activities; drop on RSVP cancel; `/ws/activities/{id}` unchanged; test through Nginx. execplan: yes WebSocket message payloads never contain exact addresses or coordinates (INV-20). Test that RSVP cancellation, sign-out and host cancellation stop private delivery immediately, and that two API processes broadcast through Redis. Reuse the existing live RSVP access rule for confirmed seats and offers strictly before offer_expires_at. Test that a socket loses access at expiry even when the worker has not updated the RSVP. |
| UI align 2 | Refined Mono follow-up | T-W4.02 | Before T-W4.04, with its own owner-approved plan. Implement C10 (black colour block or category artwork with overlaid title and date), C03, C07, C08, C05, C12 and C13. PLAN.md tracks C01 and C11 as optional end-of-project work. |
| T-W4.03 | System messages, lifecycle | T-4.04 outbox, T-W4.01 | Add idempotent outbox composers for time changes, venue changes and the host's rename of already claimed gear (ADR 0019). There is no join or leave notice (owner, 2026-12-18). Cancellation is recorded during T-W4.01's cancellation transaction as a generic notice: the reason stays on the activity (ADR 0020 amendment, migration 0027 clears the copies) and the notice is announced through the W4 real-time path. Only text, `cancelled`, `time_changed` and `venue_changed` count as unread; `gear_renamed` is timeline only. Wire daily physical purge at T-W4.01's 30-day cutoffs (actual cancellation or scheduled end). |
| T-W4.04 | Chat UI | | List (unread, search), room (virtuoso, pending bubbles, day separators), info panel (Add = share, Mute, Remind, Leave = RSVP cancel). UI align 2 follows T-W4.02 and must be complete before this task. Render member messages and poll text as text nodes; names are never hidden inside an activity, even for a host whose `profile_visibility` is `private` (owner, 2026-12-19, T-W6.01); localize the four system notice codes (`cancelled`, `time_changed`, `venue_changed`, `gear_renamed`) and display the T-W4.01 rate-limit message. Next to the read-only notice of a cancelled chat, read the cancellation reason from the activity detail (authorised as in T-W3.03, ADR 0016) and show it as a text node; the chat itself never carries the reason. Sender names come from `Message.sender_name` and `sender_is_organiser` (added before this task, `docs/plans/chat-sender-names.md`); a text message with a null name shows "Deleted user". |
| T-W4.05 | Group polls (ADR 0011) | T-W4.01, T-W4.02, T-W4.04 | Migration `chat_messages.kind` adds `poll`, `chat_polls`, `chat_poll_options`, `chat_poll_votes` (§6.4); `POST /activities/{id}/polls` (idempotent by `client_message_id`, counted in both chat limits, at most 5 open), `PUT` and `DELETE /activities/{id}/polls/{message_id}/vote` (create, change or withdraw; `POLL_CLOSED` after the deadline; `CHAT_READ_ONLY`; `POLL_LIMIT_REACHED` for the sixth open poll); a vote counts only while its voter holds a seat, and the worker drops the votes of a member whose seat ended from polls that have not ended (ADR 0011 addendum); single choice, 2 to 6 options <= 80 chars, question <= 200; question and options are literal plain text, optional deadline (the composer offers presets only) no later than the chat turning read-only, no early close; two PRs, the backend first ([plan](t-w4.05.md)); `chat.poll_updated` with counts only (`docs/api/websocket.md`); composer "Poll" entry and PollCard (web_architecture §10); INV-22 and INV-27 tests (concurrent votes by one user leave one vote); en, zh-CN, ms |

Exit: two browsers exchange messages under 1 s; 30 s offline then reconnect shows gaps filled;
Leave frees the seat and the waitlisted user gets the offer. One member starts a poll, the other
votes and changes the vote, counts update live in both browsers.

### W4 exit run (real stack)

`frontend/web/e2e-real/w4-chat-polls.spec.ts` runs the exit above on the real API, PostgreSQL and
Redis, as `e2e-real/w3-core-loop.spec.ts` does for W3. Set the environment as in
[T-W3.06](t-w3.06.md) ("Run the local browser exit") with a disposable loopback database named
`gatherx_w4_exit_*` (the fixture also accepts `gatherx_w3_exit_*` and refuses any other name), then
run the migrations and the API on 127.0.0.1:8000 and start Playwright:

```sh
pnpm --filter web exec playwright test --config playwright.real.config.ts e2e-real/w4-chat-polls.spec.ts
```

No Celery worker runs. Chat messages, notices, poll counts and the RSVP consumer all go through the
outbox, so the test runs `python tests/e2e/w3_fixtures.py drain-outbox` after each action, as W3
runs `drain-email`. The command drains until the outbox is empty and prints how many events it
handled. Email and push stay queued. The "under 1 s" is counted from the end of that command to the
text appearing in the other browser. Re-run the W3 spec after it (it needs Mailpit with relay off)
and `make test-backend`.

Three people: the host, A and B (the fixture accounts keep their W3 names). The run:

1. The host publishes an activity with two places and takes one.
2. A joins; B joins the waitlist and cannot open the chat.
3. The host and A talk in the room. Markup shows as typed, and nothing arrives before the drain.
4. The host moves the end time. The notice reaches A's list (a dot on the Chat link, the preview and
   an unread count of 1) and then A's room.
5. The host starts a poll that ends before the activity. A votes, changes the vote and withdraws;
   the host sees each count change, and the typed `<i>` stays text.
6. A and the host vote. Both rooms show two votes.
7. A leaves. A's vote disappears from the host's count; B gets the offer, accepts, reads the room
   and votes.
8. B goes offline for 30 seconds. The host sends a message and changes the vote. Nothing reaches
   B while offline; after reconnecting B has the message and the right counts.
9. The host cancels with a reason. B's room shows the notice and the reason, no message box, a
   closed poll with the counts it had, and the API refuses a send and a vote with
   `CHAT_READ_ONLY`.
10. B reads the list and the room again and sees the same state.

The check on real phones is not part of this run. It is replaced by the in-app chat check in A1.05
on the emulator (PLAN.md, W4 wrap-up note; owner decision 2026-12-21).

## W5 Calendar and notifications (1.5 weeks)

| ID | Task | Reuse | Acceptance |
|---|---|---|---|
| T-W5.01 | Email and in-app | T-5.01 notifications | Channels `email`, `in_app`; templates en, zh-CN, ms; critical kinds never suppressed (INV-24). Test that iCalendar (`.ics`) email attachments omit the exact venue address and coordinates (INV-20). Plan: [docs/plans/t-w5.01.md](t-w5.01.md), ADR 0022. Owner decisions 2026-12-19: emails link to plain deep links (`/a/{slug}`, offers `?offer=1`); signing in as the account is required and opening a link does nothing; no one-click tokens; the booking confirmation after an accepted offer is sent like any other (ADR 0022 revision, W5 exit); no click or open tracking in W5; one rules table; reminders, offers and confirmations are re-checked just before sending; email is at least once with a stable Message-ID. PR 1 backend, PR 2 web (the `?offer=1` card on the activity page, the email switch in settings, the sign-up language). |
| T-W5.02 | Notification center | | `GET /notifications`, read, read-all; offer card; badge via `notification.created`; when the user opens the site with a pending waitlist offer or reconfirmation request, a popup shows it and lets them accept or reply there; once closed, it is still in the notification center (owner, 2026-12-17). Also (owner, 2026-12-19): a refresh keeps the notifications; in-app notifications made while the WebSocket was down appear after it reconnects; the unread count is read again after a reconnect; two browsers on one account show the same read state; a repeated outbox event makes no second notification; a real-time event is published only after the database commit. The center never shows research snapshots (`research_snapshot_at` set, ADR 0022). |
| T-W5.03 | User reminders | T-5.02 scheduler | `rsvp_reminders` (30, 60, 180 min), `PUT /rsvps/{id}/reminders`, defaults in `user_settings`; rescheduled on `schedule_version` |
| T-W5.04 | Calendar | | FullCalendar month and week from GET /users/me/rsvps + hosted; .ics per activity and Google Calendar link. Inherit T-W3.05's field allowlist and privacy tests. Calendar output omits addresses, venue and area coordinates, payment instructions, participant identities, chat and cancellation reasons (INV-20, D-08). Verify the whitelist and calendar escaping even for hosts, including LOCATION, GEO and ATTENDEE. An `.ics` file is an export only: it does not promise that a calendar the user already imported from updates by itself. The UID stays the same for an activity and SEQUENCE is its `schedule_version` (ADR 0022). |

Exit: join, get confirmation email with `.ics`; host changes time; reminder rescheduled, update email arrives.

The [W5 exit plan](w5-exit.md) covers the real-stack journeys and three consecutive runs of each
W3, W4 and W5 suite. How it was run is in the next section.

### W5 exit run (real stack)

`frontend/web/e2e-real/w5-notifications.spec.ts` holds the W5 browser checks. Set the environment as
for the W4 exit run, with a disposable loopback database named `gatherx_w5_exit_*` (the fixture
accepts `gatherx_w[345]_exit_*` and refuses any other name), and Mailpit with relay off. Run the
spec as in W4 (`playwright test --config playwright.real.config.ts e2e-real/w5-notifications.spec.ts
--workers=1 --retries=0`), then the W3 and W4 specs.

No worker runs, so `tests/e2e/w3_fixtures.py` stands in for it:

- `drain-outbox` (as in W4) runs the RSVP consumer and the `notification.created` events.
- `drain-scheduled [--at TIME]` runs the reminder tasks that are due, and `drain-notifications [--at
  TIME]` sends the email notifications through the real SMTP adapter to Mailpit.
- `--at` moves two clocks in that one process: the scheduler's claim time and the RSVP module's own
  `now`, which decides whether a reminder is inside its window. Nothing stored changes, so the
  test reads the real due times and keys. This is how a run of a few minutes reaches "24 hours
  before". Past the old start it also claims other activities' tasks in the same database; those
  tests do not look at them.
- `inspect SLUG` prints the activity, its scheduled tasks, notification rows and seats as JSON.
  `mail ADDRESS` prints every Mailpit message for one recipient, parsed (subject, decoded text, the
  `.ics` unfolded, its longest line).

The tests (a person uses the real browser, sockets and cookies):

1. Join and read both emails (zh-CN and ms): subject, time, link, `.ics` UID, SEQUENCE, start and end,
   only the allowed calendar fields, lines of at most 75 octets, no address or coordinates in any
   header, text or calendar. The Message-ID is the notification row's id.
2. Move the event three days later. The old tasks are cancelled, the new keys carry the new
   schedule version and the exact new deadlines. Past the old deadlines nothing is sent. At each new
   threshold one email and one in-app row go out per kind and chosen offset. The change email keeps
   the UID and raises SEQUENCE.
3. With optional emails off: confirmation and chosen reminder are held back (`email_opt_out`, in-app
   rows stay); the time and place changes, removal, cancellation (no reason in the email) and the
   T-24h and T-2h reminders still arrive.
4. With email off for B, the offer email still arrives. The literal `?offer=1` link in a signed-out
   browser asks for sign-in and returns to the card; the booking stays an offer until Accept; the
   confirmation email with its `.ics` follows.
5. The bell and the open list follow the real `/ws/me` within W4's 1 second. With the connection
   down for 35 seconds (the page notices through its 20 s ping and 8 s answer, as in W4) a change
   is made; after the socket reconnects the row and the count appear once, with no reload, and the
   count equals the API's.

6. The calendar cross-check, inside the reschedule test: from a New York browser the host and A see
   the activity once at 10:00 Malaysia time on the new date, and the `.ics` downloaded from the
   calendar has the change email's UID, SEQUENCE, start, end, summary and URL, only allowed fields,
   no address or coordinates; someone with no place in the activity cannot export it.

Each exit test prints one `W5-RECORD` line with what must not change from run to run (mail kinds,
deadlines as minutes before the start, UID kept, SEQUENCE).

## W6 Profile (1.5 weeks)

| ID | Task | Acceptance |
|---|---|---|
| T-W6.01 | Profile API | `GET /users/{username}` by `profile_visibility`; `/stats` (heatmap counts, category mix); `/history` cursor; show-up rate self only (D-09); the host's name is hidden only from people outside the activity (owner, 2026-12-19, replacing the 2026-12-18 rule that also hid it in chat): inside an activity every member sees real names whatever `profile_visibility` says (chat `sender_name`, gear claimants, host roster, room list), and `Message` gets no `sender_hidden` field; `ActivityView.organiser_name` is the real name when the viewer is a member of that activity (the host, a live seat, or a seat kept read access after a cancellation), otherwise a `private` host gives the placeholder "Host" with `organiser_hidden` true, and a `members` host gives the real name to a person who ever shared an activity with the host and the placeholder to everyone else; tests: the same private host shows the real name in the chat of their own activity and "Host" on an Explore card and on the activity page of a stranger. New `profiles` module (D-17 addition); `profile_visibility` exposed in the settings API; plan `docs/plans/t-w6.01.md` |
| T-W6.02 | Media upload ([plan](t-w6.02.md), ADR 0023) | `media_files`; avatar and banner endpoints; Pillow re-encodes WebP from JPEG, PNG or WebP and strips EXIF (INV-23 tests); bounded uploads. The authenticated media writes and visibility-checked reads use a `Storage` interface, implemented on local disk. Conditional requests recheck visibility before returning 304. Account settings supports upload, preview and removal. |
| T-W6.03 | Profile page and edit | Banner, avatar, member since, current groups, tabs Groups, History, Stats (a heatmap and a radar drawn as our own SVG components, no chart library, owner 2026-12-19); edit modal with crop. Note: PR 5 removes the Stats tab and shows the charts under the header (ui-spec ActivityStats, ADR 0026) |
| T-W6.04 | History | `/history` with filters and month groups. Move the host list into the Hosting tab, put activities that have yet to start first, and redirect existing `/hosted` links to it. Join again opens Explore with the activity's category and area selected. Host again prefills a new Create draft. **Settings > Dashboard cancelled by the owner:** upcoming activities already appear in the owner's profile Groups, Calendar and For You. The History page covers past activity. The owner's profile will show the attendance rate once D-09 is confirmed. [Plan](t-w6.04.md). |
| T-W6.05 | Share profile (deferred to Backlog) | `/u/:username` OG; username change once per 30 days; 90-day redirect. Outside the research scope. Offline research takes priority. Note (D-39, **Approved, not built**): the username change itself (once every 30 days; the old link redirects for 90 days; old names stay reserved for good; a viewer who may not see the profile gets the same 404; deleting the account stops the redirect at once) is built with Settings in the D-40 order; only the Open Graph preview stays here |
| T-W6.06 | Attendance badges (ADR 0011; removed by ADR 0026: PR 4 deletes the module, the UI and, with migration 0035, the tables after a backup and rehearsal; host verification stays) | Needs T-W3.03 (verification UI), T-W5.01 and T-W5.02 (in-app notifications), T-W6.01, T-W6.03. Migration `badge_attendance`, `user_badges` (§6.12, `UNIQUE NULLS NOT DISTINCT`); `badges` module with the catalogue in code (`badges_v1`: total 1, 5, 10, 25, 50; per category 5, 20); `checkin` emits `attendance.verified` when verification leaves no one pending; consumer reconciles the ledger and awards once; backfill from existing authoritative attendance labels so activities verified before the pilot can also earn badges; `badge.awarded` -> one in-app notification (no email, no push); never revoked; `GET /users/{username}/badges` (earned by `profile_visibility`, progress for self only); BadgeWall on the profile; import-linter contract: `badges` imports no `experiment`, `prediction`, `recommend`, `grouping` (a `forbidden` contract in `backend/pyproject.toml`, direct and indirect, switched on in the commit that creates the module, with its assertion in `tests/backend/unit/test_import_contracts.py` and a deliberate violation shown to fail; `badges` placed in the `module-layers` contract; D-17); INV-26 tests (duplicate events award once; RSVP or `unknown` alone awards nothing; host's own RSVP excluded; same verified attendance gives the same badges in control and treatment activities); en, zh-CN, ms; done before T-W8.06. execplan: yes |

Order and rules (owner, 2026-12-19; per-task plans in `docs/plans/t-w6.NN.md`):

1. T-W6.01 first (backend PR, then a small web PR for the placeholder text and `organiser_hidden`).
2. T-W6.06 backend half next: migration, `attendance.verified` emitted by `checkin` (also when the attended list is empty but the activity has a booking, so a correction that empties it reaches the ledger), the `badges` consumer, the backfill script (idempotent, not a migration, same rule as live, no notice for a backfilled badge, `awarded_at` = the original verification time), the import-linter `forbidden` contract switched on in the commit that creates the module. The real two-arm run waits for T-W8.06. Status 2026-12-20: backend half merged in PR #45 ([plan](t-w6.06.md)).
3. T-W6.02, then T-W6.03, T-W6.04, then the [T-W6.06 web half](t-w6.06-web.md). T-W6.05 is deferred until after offline research.
4. Dependencies: no chart library. The owner approved pinned Pillow and `python-multipart` for T-W6.02; a crop component is decided in T-W6.03.
5. First screen: W6 may add at most 4 kB gzip to the static entry JS (237.08 kB after W5, a historical figure from before the i18n split; static entry JS gzip: 225 kB warning, 250 kB hard limit). Every PR measures the W6 change and keeps heavy UI in lazy route chunks. Translation loading by route and language landed before T-W6.04 (PR #50).
6. Research: the show-up rate is shown to its owner only and is a user-level co-intervention to write into the protocol (§14.3); no profile-view tracking. (The `user_badges` export and the `badge_awarded` kind went with ADR 0026.)

Exit: crop a new avatar; logged-out browser sees exactly what visibility allows. After a verified
first attendance the user gets the in-app badge notice and sees the badge on the profile (met in
W6; badges are removed by ADR 0026).
The [W6 exit plan](w6-exit.md) also covers attendance correction, silent backfill, profile and
avatar access across four viewer roles, host names on each surface, and History repeat actions.
Run each of the W3 through W6 real-stack suites three times.

## W7 Security and preferences (1.5 weeks)

Order (owner, 2026-12-21; D-31 from 2026-12-22, D-40 from 2026-12-24): W7 waits for A1 (A1.01 to A1.08). Before the deployment ([plan](deploy-azure.md))
one part is done, after A1: the security part of T-W7.05. T-W7.02's immediate refusal (INV-30) moves
earlier, to D-40 step 4 before the account deletion, and is only rechecked before the deployment.
The security part of T-W7.05 includes the pre-deploy invariant tests (owner, 2026-12-22;
list in PLAN.md Backlog). The rest of W7 follows the deployment work.

| ID | Task | Acceptance |
|---|---|---|
| T-W7.01 | MFA | TOTP setup QR, verify, disable (password + code), 10 recovery codes, login challenge |
| T-W7.02 | Sessions and account | Sessions list and revoke; email change with verification and password change in settings (moved from T-W1.05); with email change, re-check whether recommendations, chat, accepting a waitlist offer and leaving need a verified email (today only create and join check it, system_design §15.1; owner, 2026-12-22); revoking a session or resetting the password also rejects that session's access tokens at once, not only after their 15 min expiry (moved from T-W1.05); deactivate. Account deletion follows ADR 0028 (D-38, **Approved, not built**): password confirmation, no grace period, no download; it replaces the 30-day grace planned here. Order (D-40 step 4): first the immediate refusal at every entry point (INV-30), which also covers the revoked session and the password reset above and T-W8.05's deactivated account; then the deletion; then the page. Before the deployment the refusal is only rechecked. Poll votes on deletion: the account row stays, so no foreign key removes them; votes in polls that have not ended are deleted and recounted, votes in ended polls stay under "Deleted user" until the chat is purged and the result does not change (INV-27); test both. RSVPs of activities that have not started are left with promotion; those of started or ended ones, the host seat and attendance stay unchanged. Disabling or deleting an account immediately revokes access to all private interfaces. A deleted account's chat messages stay, with `sender_name` null; the Web shows "Deleted user" (owner, 2026-12-18; no account deletion exists before this task). Test with already issued credentials across HTTP and realtime. On account deletion, remove all its avatar and banner files from Storage, including current images and any pending cleanup. Test physical removal from local disk and 404 on the old URLs. |
| T-W7.03 | Privacy | `profile_visibility`, `invite_policy` enforced server-side with tests |
| T-W7.04 | Translation | Human review of zh-CN and ms text; `review.json` emptied; long-string layout check |
| T-W7.05 | Hardening audit | Authz matrix review, CSP and headers (Sonner style injection and Zod eval probe resolved and verified in T-W5.04), rate limits, `docs/security/asvs-l1.md`, `pnpm audit`, `pip-audit`, axe and Lighthouse on all routes Migrate the existing RSVP, notification and check-in raw SQL outbox producers to the outbox API (ADR 0015). Verify Uvicorn, WebSocket and proxy log redaction. Use route templates for sensitive paths and specify IP retention or masking. Test against query and path tokens, precise locations and personal data. Rate-limit `POST /api/v1/share/activity/{slug}/click` per (client IP, activity slug). Silently discard over-limit requests with the usual 204 and leave the aggregate unchanged. Test that in-limit requests increment the count, over-limit requests do not, and different IPs and slugs have independent limits. Before the deployment, add `test_invXX_*` tests for INV-06, INV-18, INV-21, INV-24 and INV-25 (owner, 2026-12-22; PLAN.md Backlog). |
| T-W7.06 | Google sign-in (P2, optional) | OAuth 2.0 + OIDC using `auth_identities` (§6); signing in with the same verified email as an existing account links it automatically |

Exit: W1 to W7 E2E green in CI; no open high findings.

## W8 Research and pilot readiness (3 weeks)

**Pilot pause (owner, 2026-12-21, D-25).** The online pilot waits until the owner has testers and the
ethics requirements are confirmed. Until then these parts of W8 are `deferred`, not scheduled:
experiment arms and randomisation (the experiments module, the arm-dependent behaviour in
T-W8.02 and T-W8.04), interventions and reconfirmation prompts (T-W8.02), the research consent
flow (T-W8.08) and research exports and experiment freeze (T-W8.05). D-06's online primary
metrics wait with them. The server CLI's account and activity commands, check-in, real-stack E2E,
and production deployment keep their place; T-W8.06 no longer waits for T-W8.08 until the pilot resumes, and its consent dry run, config
freeze and study-end deletion steps move with the pilot. T-W8.01 still swaps the v0 ranker for
weighted + MMR for everyone, with no experiment arm, and recommendation logging continues (owner,
2026-12-21, D-27; offline RQ1 evidence in D-27). The offline research tasks (T-6.xx) are not
affected.

**Brought forward (owner, 2026-12-22, D-31; order D-40 from 2026-12-24).** T-W8.04, T-W8.01 and T-W8.02 run in that order after
the Share, Edit profile and Settings step and before the activity photo banner and U3, the same for everyone: no arms, no consent and no exports. Each starts with a
plan. Their prerequisites are in the rows below.

| ID | Task | Needs | Acceptance |
|---|---|---|---|
| T-W8.01 | RQ1 ranker | T-6.08, T-7.01, the RQ1 supplementary offline experiment on the twelve broad categories (D-31) under a new version name, leaving `research/artifacts/rq1/freeze-v1` and `replay-v1` unchanged, PR 5 and PR 6 | Weighted + MMR replaces v0 behind `Ranker` for everyone, with no experiment arm (D-27); the skill-fit input follows the PR 6 plan (ADR 0026): before T-W8.01, replay-v2 (a new version name; `replay-v1` and its results unchanged) measures level fit as "last level against activity level" on feature schema `rq1-candidate-v2`, with an ablation without it (owner, 2026-12-23); contract unchanged; offline join attribution in the analysis pipeline (24 h after the latest preceding impression, RSVP timestamps and `source`; ADR 0014) Recheck eligibility before persisting served impressions, and match each impression to its activity ID. Test cancellation during generation and retrying failed departure events within the same session. Separate declared sources, valid direct impression links and 24-hour inferred attribution. Validate source and impression combinations. To evaluate, not planned (the project lead decides, D-41): turn activity titles and descriptions into vectors with an existing text model and compare ranking with and without them; no implementation or new dependency before that decision. |
| T-W8.02 | RQ2 risk | T-6.03 to T-6.05, T-7.04, T-7.05; before it goes live, the project lead decides the use of attendance data (D-31, D-41) | Scheduled predictions and the activity-level risk, for everyone with no arms. The host of the activity sees only a shortfall warning in words, never a percentage, and none when so few people have joined that it would point to one person; the plan proposes that threshold (INV-13). Nobody is asked to reconfirm and no participant gets a targeted message (owner, 2026-12-22, option A); interventions and the reconfirm button wait for the pilot. The plan lists the data used, its retention and what happens to it when an account is deleted. The risk endpoint authorises "is the activity's creator", not `require_roster_access` (D-12) Build supervised samples from authoritative attendance_labels and exclude host seats and unknown labels. Test label corrections and cancellation outcomes in the extract. Export cancelled_after_start without the free-text reason. Exclude removed_by_host withdrawals from participant cancellation features and labels. INV-13 backend test (owner, 2026-12-22): no API response returns an individual attendance probability or risk; web lint alone is not enough. |
| T-W8.03 | Web check-in | T-5.04 | Host screen shows rotating QR; participant scans, opens `/checkin/:token`; verification reuses T-5.04 |
| T-W8.04 | RQ3 teams | T-6.06, T-6.07, T-7.06, T-7.07, the RQ3 supplementary offline experiment on three discrete levels (D-31), PR 6 | The host turns on teams with a switch, shown only when the category asks for a level and the activity allows at least 4 players; the host can change it in the edit page until the start. The host generates teams from the confirmed members' RSVP levels (Beginner, Intermediate, Advanced as 1, 2, 3) and pair history (§13, D-22), adjusts them and confirms; members see the teams only after that, on the activity page and as a system message. No match results and no online ratings; OpenSkill stays offline (ADR 0026). Decided, not yet in an ADR (D-42, owner 2026-12-24): teams use OpenSkill with starting ratings from the three levels, and after the host enters the match result the ratings are updated; the T-W8.04 plan comes first and a new ADR follows it, and ADR 0026 decision 6 (no match results, no online ratings) stands until that ADR is accepted. The plan says how a member with no RSVP level is placed. Same for everyone, no arms |
| T-W8.05 | Server CLI (ADR 0026) | T-8.02, T-8.03 | Commands the owner runs on the server, each run logged in `audit_logs`; no web UI, no moderation queue: deactivate an account, take down an activity, attendance audit, experiment freeze, pseudonymised export (including verification-reminder delivery, ADR 0011; recommendation requests, candidates and impressions for users with active research consent, per-export user pseudonyms, no correlation `request_id`, ADR 0014). Acceptance (owner, 2026-12-22): after a deactivation, every chat REST endpoint (list, history, send, read, mute, create poll, vote, withdraw vote), the host's remove-member and the roster reject the account at once, with already issued access tokens too; one test per endpoint. Today these do not check the account status (found in PR 3). This refusal and its tests are built with INV-30 in D-40 step 4 (2026-12-24), and rechecked before the deployment. |
| T-W8.08 | Research consent flow | Ethics-approved text | Present the approved text, record consent versions and support withdrawal. Blocks T-W8.06. Accept only research consent versions approved in server configuration, and define which new consent can restart capture after withdrawal. Test blank configuration, rejected old versions and withdrawal racing attribution. |
| T-W8.06 | Pilot readiness | T-9.01 to T-9.04, T-W8.07, T-W8.08 | prod compose, Nginx, TLS; Nginx forwards /share/ to the API, and the pilot dry run verifies a real share preview; forward /media/ to FastAPI under ADR 0023, keep the shared API and worker volume private, and verify a revoked viewer receives 404 with a previously valid ETag; production SMTP for verification and reset mail (moved from T-W1.05; zero budget: compare the free options, e.g. university relay or a free tier, then choose); backup and restore drill; monitoring; runbook; configs frozen; the dry run exercises consent and checks that verification reminders behave the same in both arms Run EXPLAIN and load tests for area filtering and long waitlist promotion, including lock duration. In the restore drill use same-area, same-name venues from distinct creators and verify their addresses are preserved. End of study (owner, 2026-12-19): the runbook has a step that deletes all research snapshots when the study ends, notification snapshots (`research_snapshot_at` set, ADR 0022) as well as the recommendation snapshots; the time and the method of deletion match the ethics application, and a test or a dry-run step shows that none are left. |
| T-W8.07 | Real-stack E2E (before the pilot) | T-W1.06, T-W3, mocked e2e | Playwright against the real API, PostgreSQL, Redis, Celery worker and Mailpit (compose), locally and in a CI job (a CI change, approved in this task): sign up, open the verification link from Mailpit, onboard, then the main pilot path (find an activity, join, check in). Must pass before T-W8.06. Added by the owner on 2026-12-11 (from T-W1.06 Q8) Cover real cookie and CSRF integration during publishing, worker-delayed offer expiry and hidden addresses, cross-tab account changes and host attendance verification. |

Verify query plans with `EXPLAIN (ANALYZE, BUFFERS)` for discovery, recommendation candidates, roster and outbox claims. Run API load and worker crash recovery tests.

Exit: dry-run week with 5 to 10 friends. The export contains every label the analysis needs.

## A1 Android rebuild (unfrozen 2026-12-21, plan approved)

Owner decision, 2026-12-21 (D-25): A1 no longer waits for W8. The plan is `docs/plans/a1.md`, approved
with D-28 and D-29; no change to `frontend/mobile/` before A1.00 starts. W7, T-6.08 and A1 tasks run one after the
other in the same session, and each PR is merged before the next one opens.

Rebuild `frontend/mobile` from the finished web: same API, flows, `shared/i18n`, `shared/schemas`,
tokens; add push, camera QR, GPS check-in, App Links for `/a/` and `/u/`. Detail before starting.
Push notifications and in-app popups for offers, reminders and reconfirmation (owner, 2026-12-17).
If the pilot starts before A1, RQ2 messages reach participants by email and in-app only.
