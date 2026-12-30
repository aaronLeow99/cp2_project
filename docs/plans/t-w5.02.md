# T-W5.02 Notification center

> **Record of a finished plan.** It shows how this part was planned and built. The current state is in
> `docs/architecture/system_design.md` and `PLAN.md`. PR numbers and commit ids refer to the original private repository.

Status: plan approved 2026-12-19; PR 1 (backend) in progress. Base: main `0ac4359`.
Why: ADR 0022 (in-app rows from T-W5.01). What: system design §9.3 (`GET /notifications`,
`POST /notifications/{id}/opened`, `POST /notifications/read-all`), §9.4 (`notification.created`),
web architecture §12, web roadmap T-W5.02, ui-spec "Notifications", LAYOUT.md `/notifications`.

## Scope (approved W5 plan and owner additions)

- `GET /notifications`, read one, read all; the in-app list at `/notifications`; the unread badge
  on the Notifications nav item, kept current by `notification.created`.
- An offer item in the list carries an Accept button while the offer is still open.
- A popup when the user opens the site with a pending waitlist offer; accept there, or close it.
  Closed is remembered in the browser session only (sessionStorage); the server records nothing.
  The item stays in the center. Reconfirmation joins the popup in T-W8.02.
- Owner additions (2026-12-19): a refresh keeps the notifications; in-app notifications made while
  the socket was down appear after it reconnects; the unread count is read again after a
  reconnect; two browsers on one account show the same read state; a repeated outbox event makes
  no second notification; a real-time event is published only after the database commit.
- The center never shows research snapshots (`research_snapshot_at` set).
- From the PR #34 review: while the `?offer=1` card shows, the activity bar hides its own Accept
  button (Decline and the rest stay). In the web PR, with a test.
- No push (A1), no chat-message notifications (W5 decision), no click or open tracking.

## Backend (PR 1)

**Data.** No new table and no new column: `opened_at` is the read time. Migration 0030 adds one
partial index for the inbox, `(user_id, created_at DESC, id DESC) WHERE channel = 'in_app' AND
research_snapshot_at IS NULL`. (No archive, owner Q1.)

**`notification.created`.** `repository.add` inserts the outbox event in the same transaction as
an in-app row, and only when the row was really inserted. A repeated `rsvp.updated` or reminder
hits the existing idempotency key, inserts nothing, and so publishes nothing. The dispatcher
publishes after the commit, as for every outbox event. Payload: `activity_id`, `notification_id`,
`user_id`; no text. `/ws/me` gives it only to the peers of that user, whether or not they still
have the room (a removed or cancelled member must still hear about it). The Android
`/ws/activities/{id}` socket never forwards it, so other members never see it.

**Endpoints** (new `notifications/router.py` and `schemas.py`, cookie or bearer auth as elsewhere,
`Cache-Control: no-store`):

- `GET /api/v1/notifications?cursor=&limit=` (limit 1 to 50, default 20): newest first, keyset
  on `(created_at, id)` with the last id as cursor. Only the caller's `in_app` rows without a
  snapshot. Response `{items, next_cursor, unread_count}`. Item: `id`, `kind`, `created_at`,
  `read_at`, `activity {id, public_slug, title, starts_at, status}`, and `offer {rsvp_id, version,
  expires_at}` or null. `offer` is set only for an `rsvp_offer` row whose RSVP is still offered to
  the caller at the same version and has not run out, read now. No address, venue or names
  (INV-20). The text is made on the web from `kind`, so stored rows stay content-free.
- `POST /api/v1/notifications/{id}/opened`: sets `read_at` once; 204, also when already read.
  Another user's id or an unknown id: 404 `NOTIFICATION_NOT_FOUND` (the same answer, so nothing
  leaks). CSRF for cookie sessions.
- `POST /api/v1/notifications/read-all`: marks every unread row of the caller created up to now;
  returns `{unread_count}` (0 unless rows arrived meanwhile).
- Read state across browsers: no new event type. A browser reads the list again on focus, on
  socket reconnect and on every `notification.created`, so two browsers agree once either is
  looked at. (Live read sync would need a `notification.read` event, not in §9.4; the owner
  chose not to add one.)

**Offer popup data.** Existing `GET /users/me/rsvps?upcoming=true` (status `offered`,
`offer_expires_at`, title, start, version). No new endpoint.

**Docs.** system design §9.3 response shapes, `docs/api/websocket.md` for `notification.created`,
OpenAPI snapshot and generated client, ADR 0022 consequences line, PLAN.md.

**Tests.** List: own rows only, in-app only, no snapshots, newest first, cursor pages without
gaps or repeats, limit bounds, unread count, `offer` only while the offer is open (taken, expired,
newer version, someone else's), no address in the body. Read: once, idempotent, 404 for another
user and unknown ids, CSRF. Read-all: own rows only; a row made after it stays unread.
`notification.created`: one outbox event per new in-app row; a repeated `rsvp.updated` and a
re-run reminder make neither a second row nor a second event; a rolled-back transaction leaves no
event; nothing reaches Redis before the dispatcher runs; on a real `/ws/me`, the recipient's two
tabs get it, another member of the same activity does not, a removed member still does. Migration
0030 upgrade and downgrade. Import contracts unchanged (`notifications` reads no experiment data).

## Web (PR 2)

- `/notifications` (the nav item stops saying "Coming soon"): heading, unread line, Mark all as
  read, the list (kind icon, text from kind and title, start time in Malaysia time, relative time,
  unread dot), load more. Opening an item marks it read and goes to `/a/{slug}`
  (`?offer=1` for an offer). An open offer shows Accept in the row (existing accept endpoint).
  Tabs: All and Unread (owner Q2).
- Badge: unread count on the Notifications item in the sidebar, rail and phone bar (text for
  screen readers, "9+" past 9). TanStack Query; `notification.created` and reconnect invalidate
  the list and the count; refetch on focus.
- Offer popup: on a signed-in page, offers from `GET /users/me/rsvps?upcoming=true` that are open
  and not closed in this session. The request waits until the first screen has rendered (idle
  callback or 1.5 s, as the chat dot) and is never sent when signed out. Accept per offer, "View activity", and Close. Closing stores the
  RSVP id and version in sessionStorage; a new offer opens it again. Not on `/a/{slug}?offer=1`
  (the card is there already).
- Activity bar: no Accept while the `?offer=1` card shows.
- en, zh-CN, ms; ms keys in `review.json`. axe at 390 and 1440 px, light and dark; screenshots of
  the list, an offer row, the badge and the popup, phone 390 and desktop 1440, zh-CN and ms.
- Playwright (mocked): a refresh keeps the list; a socket drop then reconnect shows the
  notification made meanwhile and a new count; two pages on one account agree after focus;
  `notification.created` updates the badge without a reload; the popup shows once per session.
  Real stack: one run that makes an offer, sees badge and popup, accepts from the popup, then
  W3 and W4 again (the RSVP path is touched by Accept).

## As built (PR 2)

- **Route and list.** `routes/NotificationsRoute.tsx`: heading, unread line (a `status`), Mark all
  as read (disabled when nothing is unread), tabs All and Unread (`?tab=unread`), rows, load more,
  empty and error states. Unread filtering is on the loaded pages. A row is a link to
  `/a/{slug}` (`?offer=1` for `rsvp_offer`); opening an unread row marks it read, then the lists read
  again. A row of an open offer shows the hold deadline and Accept (`POST /rsvps/{id}/accept` with
  the row's `offer.version`, through `useRsvpAction`); after it is taken it says "This offer is no
  longer open" on the next read, and the accepted row keeps saying "You're in".
- **Text from the kind.** `features/notifications/kind.ts`: an icon and a sentence per kind, a
  general line for a kind this build does not know. Strings are a new `notifications` namespace
  (en, zh-CN, ms; ms keys in `review.json`).
- **Bell.** `features/notifications/watch.ts`: one request for the count (`limit=1`), then
  again on focus, on `resumed` and on `notification.created`; the same events invalidate the list.
  The shell shows the count on the Notifications item in the phone bar, the rail and the sidebar
  ("9+" past 9, the number is read out as "N unread"). The count, the chat dot and the pop-up all
  wait for one `useAfterFirstScreen` (idle callback, or 1.5 s).
- **Pop-up.** `features/notifications/components/OfferPopup.tsx`, lazy-loaded after the first
  screen: `GET /users/me/rsvps?upcoming=true&limit=100`, offers with `status offered` and a
  deadline ahead, not closed in this tab (`sessionStorage` key `gatherx.offer-popup.closed`, values
  `rsvpId:version`; the server is not told). Accept, View activity (`/a/{activity_id}`), Not now.
  It reads again on `notification.created`, on reconnect and on focus. Not shown on
  `/a/{slug}?offer=1`.
- **Activity bar.** `RsvpPanel` takes `offerCardShown`; with `?offer=1` it leaves out Accept and
  keeps Decline.
- **Events.** `notification.created` joins the client's list of live events and the shared
  `RealtimeEvent` type.
- **Known behaviour to decide.** The pop-up also opens on the activity page of the offered
  activity itself (it covers the bar's Accept; Accept in the pop-up does the same). Only
  `?offer=1` is excluded, as approved. W3 and W4 real-stack specs close the pop-up before using the
  bar.

Real stack (`e2e-real/w5-notifications.spec.ts`, new): B waits on the home page with no pop-up and
no count; A leaves; after the drain B's bell reads "1 unread" and the pop-up shows within 1 s; B
accepts from the pop-up and is in; the center lists the offer as no longer open; a second browser
marks all read and the first agrees once looked at; a reload keeps the list.

## New files

Backend: migration `0030_notification_inbox.py`, `notifications/router.py`,
`notifications/schemas.py`. One read helper in `rsvp` (is this RSVP still offered to this user at
this version), flagged here as asked. Web: `routes/NotificationsRoute.tsx`,
`features/notifications/api.ts`, `features/notifications/components/` (list item, offer popup).
Tests next to them.

Added in PR 2 beyond that list (flagged in the PR): `features/notifications/kind.ts` (icon and
sentence per kind), `features/notifications/watch.ts` (the bell's count and its events), the
`notifications` i18n namespace (three JSON files and their registration in the shared i18n index),
`e2e/notifications.spec.ts` and `e2e-real/w5-notifications.spec.ts`.

## Open questions (prototype differences)

Answered by the owner on 2026-12-19:

- **Q1 Archive.** The prototype and ui-spec have Archive and an Archived view; it would need an
  `archived_at` column and an endpoint. Decision: no archive in T-W5.02.
- **Q2 Tabs.** The prototype has All / Unread / Activities / Group chats / Reminders. Decision:
  All and Unread only. (Reminders can come with T-W5.03; Activities and Group chats when chat
  notifications exist.)
- **Read state across browsers.** Decision: no `notification.read` event. A browser reads the list
  again on focus, on reconnect and on every `notification.created`.
- **Popup request timing** (owner addition). `GET /users/me/rsvps?upcoming=true` for the popup is
  sent only when signed in, and only after the first screen has rendered, like the chat dot (idle
  callback, or 1.5 s). The initial JS stays under 250 kB gzip. Test: no such request before the
  first render.
