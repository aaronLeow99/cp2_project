# ADR 0020: REST chat access, unread state and retention

- Status: Accepted (owner, T-W4.01)
- Extends ADR 0016 (activity cancellation) and ADR 0019 (gear rename announcements).

Published activities have a chat. The host, confirmed participants and holders of an offer
strictly before its expiry can read the full retained timeline. A member's first eligible
RSVP sets the initial unread boundary. Rejoining preserves that boundary and any later read
marker. Leaving, host removal or offer expiry revokes active access without waiting for a
worker. A chat state row never grants access. Chat list projections derive access and messages
in one snapshot. Per-activity requests take the activity lock before checking the RSVP.

Cancellation immediately freezes user posting and atomically inserts a server-owned
`cancelled` message. If present, the reason uses the activity detail's plain-text contract.
The host and participants who held confirmed seats or live offers at cancellation can read
until retention expires. A waitlist place, an expired offer and earlier withdrawals do not
qualify. A normal chat remains writable for seven days after scheduled end. Both kinds of
chat expire after 30 days, measured from actual cancellation or scheduled end, respectively.
T-W4.01 hides the chat at the cutoff and provides bounded physical purge. T-W4.03 wires the
daily purge into the worker.

Member messages are literal plain text (1 to 1,000 characters), with no rich-text renderer.
Poll questions and options follow the same rule in T-W4.05. The account-scoped client UUID
deduplicates identical submissions. Redis applies sliding limits of 10 sends per account
per activity per 10 seconds and 20 sends per account across activities per minute.
Access is rechecked under the write lock after Redis returns.

T-W4.02 connects real-time delivery to the authorization policy. T-W4.03 adds other
outbox-backed system notices, including the rename of claimed gear. T-W4.04 displays
literal text and localizes system messages and send errors.

## Amendment (T-W4.03, owner decisions 2026-12-18)

- **Cancellation notice is generic.** The chat shows only that the activity was cancelled. The
  reason is stored on the activity alone and is read from the activity detail under ADR 0016's
  authorisation. This replaces "if present, the reason uses the activity detail's plain-text
  contract" above. Migration 0027 removes the reason copies already stored in chat messages.
- **Four system notices, no more:** `cancelled`, `time_changed`, `venue_changed` and
  `gear_renamed`. There is no join or leave notice: an anonymous "someone joined" says nothing,
  floods the room, and the roster already shows who is in.
- **How they are posted.** `cancelled` is inserted in the cancellation transaction and announced
  with `chat.message_created`. The other three are requested through an outbox event,
  `chat.system_message`, in the transaction that causes them. The worker posts each once: the
  message ID derives from the event's idempotency key, so a redelivery changes nothing, and the
  message takes the event's time. A published activity only; a draft has no chat.
  - `time_changed` carries the new `starts_at` and `ends_at` (UTC).
  - `venue_changed` carries nothing. The address is read from the activity under INV-20, so a
    notice never keeps an address after a member loses access.
  - `gear_renamed` carries the old and new label, and is posted only when the item has a live
    claim (ADR 0019).
- **Unread.** Member text and the notices `cancelled`, `time_changed` and `venue_changed` count.
  `gear_renamed` stays in the timeline and is never unread. A member's own text never counts.
- **Purge.** The daily infrastructure job deletes chats past their 30-day cutoff in bounded
  batches.
- **Follow-up (owner, 2026-12-18).** A queued notice for a cancelled chat, or one past its 30-day
  retention, is dropped without an error. The request that queues a time change, a venue change
  or a claimed gear rename wakes the outbox dispatcher after its transaction commits, as a sent
  message does; the minute scan covers a missed wake-up. The chat list orders by, and previews,
  only text and the three notices that count as unread, so a gear rename never moves a chat or
  replaces its preview.

## Amendment (owner, 2026-12-23): a notice takes its posting time

- **Decision.** A system notice the worker posts (`time_changed`, `venue_changed`, `level_changed`,
  `gear_renamed`) takes the time it is written to the chat, as a member's message does, and is
  ordered by that time. A time, venue or level change counts as unread by that time and is
  previewed in the chat list; a gear rename is still never unread, never previewed and never
  moves a chat (the follow-up above). This replaces "and the message takes the event's
  time" in the T-W4.03 amendment above, which stays for the record. `cancelled` is unchanged: it
  is written in the cancellation transaction itself.
- **Why.** The timeline, the read marker, the unread count, the page's catch-up after its newest
  message and the chat list all order by `(created_at, id)`. A notice the worker posted late with
  the event's time landed before messages that came after it: a member who had already read
  those never saw it as unread, and a page catching up after its newest message never fetched
  it (found in the PR 6 review, #81).
- **Order (#81 review, owner 2026-12-23).** The worker takes the same chat lock as a member's
  message (the activity row, `FOR UPDATE`, the one activity lock L1 allows) and reads the clock
  only once it holds it. The messages of one chat are therefore written one at a time, each
  with a time after the one before: a notice that waited for a member's message comes after it.
  The notice transaction holds the lock for a few milliseconds (median 7 ms in the review's
  measurement), so a host's change waits at most that long.
- **Clocks.** The API and the worker each read their own clock. Their messages are ordered
  correctly only while those clocks agree; a skew between them can still put a notice before a
  member's message by up to that skew. The code does not correct for it: production hosts keep
  time with NTP, and a development machine whose Docker clock drifts (for example after sleep)
  may show it.
- **Cost.** The notice shows when it was posted, not when the host made the change; with a slow
  worker the two differ by that delay. Notices already stored keep their event time: there is no
  migration. Posting stays idempotent: the message ID still derives from the event's idempotency
  key, so a redelivery adds nothing and keeps the first time.
