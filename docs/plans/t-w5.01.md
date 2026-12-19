# T-W5.01 Email and in-app notifications

Status: PR 1 (backend) in review. Base: main `dcb24b7`. Branch `web/t-w5.01-backend`.
Why: ADR 0022. What: system design 3.18, §6.4, §9.3, INV-20, INV-24, §12.7, §14.3.

## Where W5 stands

| Task | What | Needs |
|---|---|---|
| T-W5.01 | Channels `email` and `in_app`, templates, `.ics`, email setting, deep links | T-5.01, T-5.02 backend, the settings API |
| T-W5.02 | Center API, badge, `notification.created`, offer popup | W5.01 in-app rows |
| T-W5.03 | User reminders (30, 60, 180 min) | W5.01 channels, the scheduler |
| T-W5.04 | Calendar and `.ics` per activity | W5.01 `.ics` builder |

Push waits for the Android app (A1). Reconfirmation (`POST /rsvps/{id}/reconfirm`) is T-W8.02, so
the popup in W5.02 shows offers now and gains the reconfirmation card then.

## Owner decisions (2026-12-19)

1. **No one-click tokens.** No `action_tokens` table, no preview or redeem endpoints, no
   `actions.py`, no `action_links` router, no confirmation email after an acceptance (corrected at the W5 exit: the booking confirmation is
   sent after an acceptance, see the revision in ADR 0022). Emails link
   to `/a/{slug}` and offers to `/a/{slug}?offer=1`. Opening the page does nothing. The person
   signs in (and returns to the same page); the signed-in own account with an open offer sees
   the offer card and an Accept button that calls the existing accept endpoint; another account,
   or no open offer, sees one generic message. The web side handles `?offer=1` on the activity
   page, with no new route (PR 2).
2. **No click or open tracking in W5.**
3. **One rules table** (`notifications/rules.py`) defines each kind's channels, whether it is
   critical and whether the email setting can switch off its email. Consumers and the sender read
   it. A test keeps the critical kinds equal to INV-24.
4. **Stale messages are not sent.** T-24h, T-2h (and later the user's reminders) are checked again
   just before sending: schedule version, booking status and activity status. Offers and
   confirmations are checked the same way. Tests: after a time change, a leave, or a cancellation
   the old reminder is not sent.
5. **Email is at least once**, Message-ID from the notification id, recorded in ADR 0022.
6. **W5.02 acceptance** gains the six items in the web roadmap.
7. **Calendar:** `.ics` is an export only; UID stable; SEQUENCE is `schedule_version`.
8. From the earlier plan, unchanged: lines fold at 75 octets; rows are kept 90 days after the
   activity finished, with a snapshot for users with research consent; three languages; two PRs;
   the other recommended answers (emails omit address and reasons; no chat-message
   notifications; the email setting covers non-critical email; sign-up saves the language;
   hand-written `.ics`, no new dependency).

## Behaviour

Kinds and channels (the table in code):

| Kind | Channels | Critical | Email setting |
|---|---|---|---|
| `rsvp_confirmed` (join, accept) | email (+`.ics`), in-app | no | stops it |
| `rsvp_offer` | push, email, in-app | yes | no |
| `rsvp_changed` (time change, or lost seat with it) | push, email (+`.ics` if still confirmed), in-app | yes | no |
| `venue_changed` | email, in-app | yes | no |
| `rsvp_removed` (host removed the member) | push, email, in-app | yes | no |
| `activity_cancelled` | push, email, in-app | yes | no |
| `rsvp_expired` (offer lapsed) | in-app | no | n/a |
| `t24_standard`, `t2_standard` | push, email, in-app | yes | no |

- **Where rows are made.** The existing `rsvp.updated` consumer (`kind_for_update` maps status and
  reason to a kind) and the standard-reminder job. A venue-only change now emits `rsvp.updated`
  with the reason `venue_changed` for every active RSVP, keyed by the schedule version, with no
  RSVP version bump.
- **Idempotency.** `rsvp-notification:{event id}:{channel}` (push keeps its device key). A repeated
  event makes no second row; a delivered row is never sent again.
- **Sending an email** (`notification.deliver`, drained by `drain_notifications`, every 30 s):
  re-check staleness, then recipient (active, verified address), then the email setting for
  optional kinds, then render, then SMTP outside a transaction. Skips are `cancelled` with
  `stale`, `email_unverified`, `no_recipient` or `email_opt_out`.
- **Retention.** `purge_infrastructure` runs `notifications.purge` daily.
- **Settings.** `email_notifications` in `GET` and `PATCH /users/me/settings`; sign-up accepts an
  optional `locale` that is saved with the account.

## PR 1 (backend), files

New: migration 0029; `notifications/rules.py`, `templates.py`, `ics.py`; ADR 0022; this plan;
tests `test_notification_rules.py` (unit), `test_notification_channels.py`,
`test_migration_0029.py`. Changed: notifications models, repository and service; the worker
dispatcher and Celery schedule; the outbox drain filter; users settings (model, schema, service,
repository); auth sign-up locale; RSVP reminder and venue-change code; activities service (one
read for notice fields); `main.py` (consent withdrawal hook); OpenAPI snapshot and client; system
design 3.18; the roadmap; PLAN.md; `review.json` (`ms_email`).

Small additions to services that this plan did not list in advance, each used by exactly one
caller: `activities.notice_activity`, `users.notice_contact`, `users.lock_research_consents`,
`rsvp.held_by`. The settings tests changed shape (one new field), and three tests that read all
notification rows now filter to the push channel.

Not in PR 1: the `notification.created` event and the center (W5.02: nothing in W5.01 reads
them), and the web pages (PR 2).

## PR 2 (web), outline

`?offer=1` on the activity page (offer card with Accept, generic message otherwise); the email
switch in Settings with the sentence about what is always sent; sign-up sends the page language;
en, zh-CN, ms text, ms keys in `review.json`; screenshots at 390 and 1440 px.

As built (PR 2):

- `features/rsvp/components/OfferLinkNotice.tsx`, rendered by `ActivityRoute` above the details when
  the query is `offer=1`. The account that holds the open offer (`viewer.role` is `offered`, the
  server lists `accept_offer`, the activity is neither cancelled nor ended) gets a card with the
  deadline and an Accept button that calls the existing accept endpoint through `useRsvpAction`.
  Every other case (a member, a waitlisted person, the host, a visitor, a cancelled or ended
  activity, an offer that ran out) gets one notice with the same text, so a forwarded link says
  nothing about the account. Opening the page sends nothing. The activity bar keeps its own Accept
  button, so the card and the bar both offer it. Signed out: `RequireAuth` keeps the query through
  sign-in and onboarding.
- `features/settings/components/NotificationSettings.tsx`: a fourth Settings section with one
  switch for `email_notifications` and the sentence of what is always sent (the same list as the
  email footer). It saves at once and rolls back when the save fails.
- Sign-up sends `locale` from the page language (`AuthPage.tsx`).
- The W4 real-stack spec waits for both `/ws/me` sockets to be open before the host sends, instead
  of relying on A being slower than the host (the spec's premise was wrong: a page that connects
  after the send reads the message over REST, which is correct).

## Tests (PR 1)

- Rules: critical kinds equal INV-24 (and the doc line); critical is never email-optional; every
  email kind has a template in three languages with the same placeholders; the ms list in
  `review.json` matches the templates; the notification code reads no experiment arm.
- Rows: join makes email and in-app rows without a device; push also for a device owner and the
  drains stay separate; repeated events make no second row.
- Email: language and fallback; stable Message-ID; offer link and no token; no address,
  coordinates or cancellation reason in any email or `.ics`; `.ics` attached to the confirmation
  and time change with UID and SEQUENCE; no `.ics` when the seat went with the time change.
- INV-24: the setting stops only the confirmation, is read at send time, and every attempt stays
  logged; unverified and inactive recipients.
- Stale: 7 changes (time, venue, leave, removal, cancellation, lapsed seat, started) for both
  reminders; an old job makes no rows; a stale push; taken or lapsed offers; a left booking.
- Delivery: retry with one Message-ID; failure at the attempt limit; the at-least-once duplicate.
- Retention: delete or snapshot, 90-day boundary, second run, withdrawal deletes snapshots only.
- Settings and sign-up; venue-change event keys; migration 0029 (upgrade, constraints, downgrade).
- Existing RSVP, push and settings tests updated as noted above.
