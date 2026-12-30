# ADR 0022: Notification channels, links and research data

- Status: Accepted (owner, 2026-12-19, T-W5.01). Superseded in part by D-45 (owner, 2026-12-26):
  online RQ2 intervention arms, the research consent flow (T-W8.08) and research exports will not
  be built; notification channels, rules, deep links and operational delivery stay (existing
  `research_snapshot_at` code untouched for now).
- Addendum 2026-12-27: phone push (at the end of this file).
- Addendum 2026-12-30: fewer emails (at the end of this file).
- Extends: ADR 0010 (web-first client), ADR 0014 (research data and consent). INV-24 gains one
  item: removal by the host.

Until now a notification could only be a push to a registered Android device, so a person using
the web app received no reminder, no offer and no change notice. T-W5.01 gives the notification
table two more channels, `email` and `in_app`. Push stays as it is until the Android app returns
(A1).

## Decisions

1. **One row per channel.** An event makes one `notifications` row for each channel its kind uses,
   per recipient (and per registered device for push), idempotently by a key made from the event
   id and the channel. An in-app row is delivered when it is made and has nothing to send. An
   email row is sent by the outbox event `notification.deliver`, push by `notification.send` as
   before. `device_id` is required for push only.
2. **One rules table.** `notifications/rules.py` says, for each kind, its channels, whether it is
   critical (INV-24), whether the email setting can switch off its email, whether it is checked
   for staleness before sending, and whether its email carries an `.ics` file. The consumers and
   the sender read it; no other code decides these things. A test keeps the critical kinds equal
   to the INV-24 list in the system design.
3. **Links are plain deep links.** An email links to `/a/{public_slug}`; an offer links to
   `/a/{public_slug}?offer=1`. There are no action tokens and no one-click endpoints. Opening the
   link does nothing. The person signs in
   (and comes back to the same page), and the page shows the offer card with an Accept button
   only when the signed-in account holds an open offer; the button calls the existing accept
   endpoint. Another account, or no open offer, sees one generic message that does not say which.
   This replaces the earlier idea of tokenised one-click links: a forwarded email gives the
   recipient nothing, and there is no secret in a URL, a mail scanner or a log.
4. **Stale messages are not sent.** A reminder is checked just before it is sent, as well as when
   its job fires: the activity is published, the reminder window is open, the activity is still on
   the schedule version the reminder was made for (a time or venue change makes it stale), and
   the booking is the same confirmed one. An offer email needs the offer to be open and the same
   version; a confirmation email needs the booking to be the same confirmed one. A stale row is
   `cancelled` with the reason `stale`; rescheduling alone is not relied on.
5. **Email is at least once.** The SMTP call runs outside a transaction. If the server accepts the
   message and the status cannot be written, the outbox retries and one more copy is sent. The
   Message-ID is made from the notification id, so the copies carry the same one and a mail
   client can fold them. A failed send is retried by the outbox and ends `failed` at the attempt
   limit.
6. **Email content.** Plain text, in the recipient's language: `user_settings.locale`, saved at
   sign-up from the language of the page, else English. It names the activity and its time in
   Malaysia time and links to the activity page. It never carries the address, coordinates,
   payment instructions, other people's names or a cancellation reason (INV-20, D-08). Booking
   confirmation and time-change emails attach an `.ics` file. The strings live in the backend
   (the image is built from `backend/` alone); the ms strings are listed in `review.json` under
   `ms_email` until a reviewer approves them (T-W7.04).
7. **Calendar file.** The `.ics` file is an export. It does not promise that a calendar the person
   already imported from updates by itself. The UID is stable per activity and SEQUENCE is the
   activity's `schedule_version`, so a later file replaces the event when imported. Fields are an
   allowlist (UID, DTSTAMP, SEQUENCE, DTSTART, DTEND, SUMMARY, URL, STATUS); lines fold at 75
   octets; TEXT is escaped and control characters are dropped.
8. **Settings.** `user_settings.email_notifications` (default true) is served and changed through
   `/users/me/settings`. It stops the email of a kind that is `email_optional`: the booking
   confirmation, and the user's own reminders when T-W5.03 adds them. It is read when the email is
   sent. A critical kind is never `email_optional`. A stopped email is kept as a row, `cancelled`
   with the reason `email_opt_out`, so delivery rates have the right denominator. In-app
   notices have no switch.
9. **Removal is critical.** Removal by the host is added to INV-24. An offer that lapsed unanswered
   is told in the app only and is not critical.

## Research data and RQ2

- The notification layer reads no experiment assignment and no arm. A message that belongs to the
  RQ2 intervention (reconfirmation request, organiser alert, standby notice, targeted T-2h
  message) is a kind of its own, added by T-W8.02 and sent by the intervention code through the
  same channels. Standard reminders, offers, cancellations, changes, confirmations and the user's
  own reminders are the same in both arms (system design §12.7, §14.3).
- **Operational for everyone.** Delivery rows (kind, channel, status, attempts, times) and the
  in-app read time are needed to run the service and, by INV-24, to report delivery rates.
- **Not tracked.** No open tracking (no pixel, no tracking domain) and no click tracking in W5.
  Any such record would be research data and would need active research consent and removal on
  withdrawal (ADR 0014).
- **Retention.** A row is deleted 90 days after its activity finished. For a user with active
  research consent the row is kept as a snapshot instead (`research_snapshot_at`), because
  delivery rates are reported over the pilot (§14.3). A snapshot holds ids, kind, channel,
  status, attempts and times; it holds no message text and is never shown to the user. Withdrawing
  consent deletes the user's snapshots in the same transaction. The purge takes the consent lock
  used by withdrawal, so a withdrawal cannot race a snapshot. Research exports use consenting
  users only (§15.4).

## Revision (2026-12-19, W5 exit)

Item 3 said there is no confirmation email after an acceptance. That was wrong about the
implementation and about the decision the owner took at the W5 exit. Accepting a waitlist offer
confirms the booking like any other join, so the booking confirmation (`rsvp_confirmed`, with its
`.ics` file) is sent when the person's email setting is on, and is suppressed with reason
`email_opt_out` when it is off. This is what `notifications/rules.py` and its unit test already
did. What was rejected stays rejected: no token, no endpoint that accepts from an email, and no
change to the offer email itself, which is critical and always sent.

## Consequences and limits

- Real inbox delivery is untested until production SMTP is chosen (T-W8.06); W5 checks against
  Mailpit.
- `GET /notifications`, the badge and the `notification.created` event are T-W5.02. The in-app
  rows exist from this change; the center must hide snapshots (`research_snapshot_at` set).
  T-W5.02 (2026-12-19): the list, read one (`opened_at`) and read all; `notification.created`
  is queued with each new in-app row and sent only to that user's tabs. No archive, no
  `notification.read` event (owner decisions, `docs/plans/t-w5.02.md`).
- Deleting an account (T-W7.02) must delete the user's notification rows.
- Chat-message notifications are not part of W5; INV-25 has nothing to suppress yet.
- Alternatives rejected: tokenised one-click links (a bearer secret in an email that can be
  forwarded, scanned or logged); a device-less row per channel in a new table (a second delivery
  path for the same events); counting on rescheduling to drop stale reminders (a job already
  claimed still fires).

## Addendum (2026-12-27, phone push; owner)

Push was one English line per kind, sent by the minute scan, with no priority and no end. For the
Android app (D-28, D-29) it changes as follows. The rules stay in the one rules table.

1. **Kinds.** A venue change and the reminders a person set go by push too. The rule is now: every
   kind of INV-24 uses all three channels.
2. **Text.** Six fixed lines in en, zh-CN and ms, by `user_settings.locale`, else English. The title
   is always `GatherX`. No line has a placeholder, so no activity, place, time or person can reach
   Expo, Google or a locked screen. The ms lines are listed in `review.json` under `ms_push`.
3. **Payload.** `data` is `{"open": "notifications"}` and nothing else. D-29 planned the kind and an
   opaque notification ID; opening the notifications page needs neither. The channel stays
   `activity-updates`, the one the app has created since its first version: a phone does not show a
   push for a channel it does not have.
4. **Switch.** `user_settings.push_notifications` (default true) is served and changed through
   `/users/me/settings`. It stops only the push of a `push_optional` kind, which is the person's own
   reminder, and is read when the push is sent. A critical kind is never `push_optional`. A stopped
   push stays as a row, `cancelled` with the reason `push_opt_out`.
5. **The host's own change.** A host who also plays gets no push about a time change, a venue change
   or a cancellation, because they just did it. Their email and in-app notice, and their standard
   reminders on every channel, stay.
6. **At once.** The worker wakes the push dispatcher after the commit that queued a push, once per
   run. A run that ends before its queue is empty starts the next one, so a cancellation for a full
   activity does not wait a minute per 25 people. A run starts no new item after 60 s, below the
   worker's 100 s limit, and two unanswered calls to Expo in a row end it, so that an outage neither
   uses up the attempts of the other pushes nor holds a worker process.
7. **Priority and end.** Every push has high priority: Android may hold a normal one until the phone
   wakes, and with a short lifetime it would then never arrive. Its lifetime is worked out when it
   is sent, from the activity and the offer as they are then, less 10 s for the request:

   | Kind | The push lives until |
   |---|---|
   | offer | the offer ends |
   | T-24h reminder | 2 h before the start, when the T-2h reminder takes over |
   | T-2h reminder, own reminder | the start |
   | change, cancellation, removal | the start or one hour from now, whichever is later |

   A change, a cancellation or a removal so always has a full hour, also two minutes before the
   start or after it (owner, 2026-12-28): a phone without a network for a moment would miss it
   otherwise. No push of any kind lives longer than 28 days (2,419,200 s), the most Firebase
   accepts, because an activity can be 180 days away. With no time left the push is not sent:
   `cancelled`, reason `expired`.

Limits: a push already handed to Expo keeps the lifetime it was given if the host then moves the
activity, and one already shown on a phone stays there after the offer ends. Reminders still start
with the minute scan, so they can be a minute late. A failed push is tried again by the minute scan
after 30 s or more. Real delivery is untested until the Expo and Firebase accounts exist (A1).

## Addendum (2026-12-30, fewer emails; owner)

The owner decided to send far fewer emails. It replaces the email channel of the decisions and
addenda above; the in-app and push channels do not change.

1. **What is emailed.** The standard T-24h reminder and the reminders a person set. Verification
   and password-reset mail are not notifications and do not change.
2. **What is no longer emailed.** The booking confirmation, the T-2h reminder, the offer, a time
   change, a venue change, a removal and a cancellation (by the host or by a takedown). The rules
   table still has one row per kind; only its channels changed.
3. **Considered and not chosen.** Emailing the offer and the four changes only to a person with no
   registered phone.
4. **Accepted consequence.** A person who uses only the website, or has notifications off on the
   phone, learns of an offer, a change or a cancellation when they open GatherX. An offer can end
   before they see it.
5. **Queued at deployment.** An email row of a kind that is no longer emailed is not sent:
   `cancelled`, reason `email_retired`. Links already sent, `?offer=1` included, keep working.
6. **Gone with the emails.** The `.ics` attachment (the download on the activity page stays,
   decision 7), the staleness check of the booking confirmation, and the `?offer=1` link in new
   mail. The email switch now stops only the person's own reminders.

## Addendum (owner, 2026-12-30): an offer that stays open over a time change

Decision 4 asked for the same RSVP version for an offer. A time change raises that version and can
keep the offer open, so the version no longer decides. A message about an offer is current while its
person holds an open offer on that booking: status `offered` and before the deadline. The inbox
returns the version the RSVP has now, which is the one to accept. An accepted, expired or withdrawn
offer is stale as before. The `rsvp_changed` notice of the time change is still sent.
