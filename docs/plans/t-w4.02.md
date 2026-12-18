# T-W4.02 Multiplexed WebSocket

Status: in review. Base: main `065d9de` (PR #23). Branch: `web/t-w4.02`.

## Goal and current behavior

Deliver the additive `POST /api/v1/ws-tickets` and `/ws/me` contracts from
system_design section 9.4 and web_architecture section 7. The established Android
route `/ws/activities/{activity_id}` keeps its current behavior. The legacy route
subscribes to one Redis channel per connection and also checks PostgreSQL while
idle. The Web route will share Redis subscriptions per API process. REST remains
the authority for chat history, authorization and recovery after reconnect.

## Milestones

1. **Ticket and session identity.** Add the Web ticket endpoint and multiplex
   route under `backend/src/gatherx/realtime/`. Use the existing browser cookie,
   Origin and CSRF checks. Issue a random, single-use ticket with a 30-second
   Redis TTL and consume it atomically across API processes. Reuse auth's
   service boundary to validate the access account against the current refresh
   session family. Keep the ticket in memory until upgrade. Redact its value
   in the application, server and test proxy logs, on success and rejection.
   Apply the existing error envelope to ticket issuance and document handshake
   denial, policy close 1008 and temporary dependency close 1013.

2. **Activity multiplexing and revocation.** Reuse the existing Redis activity
   broadcast and versioned envelope. Share a subscriber per API process and
   fan each event out only to eligible sockets. Read the current access set from
   the activity and RSVP services: activity host, confirmed seat or offer with
   `offer_expires_at > now()`. Use an expiry deadline for offered seats, even
   if the worker has not run. Send one `activity.access_changed` invalidation containing
   only the activity ID to the affected subscriber on exit, removal or expiry. Recheck account/session and room authorization in
   batches before dispatch, with database work outside the async loop. Reuse a
   committed RSVP or activity event to add or drop a room. For API actions
   that revoke access, publish a small post-commit invalidation signal for
   prompt cleanup without waiting for the periodic outbox. Use the database
   check for correctness when a signal is delayed or lost. After revoking the
   refresh family, signal logout across processes and close that family's
   sockets. Keep connections for rooms the member can still access. Reuse the
   worker's durable outbox for business events. Do not put network calls in
   business transactions.

3. **Privacy and browser recovery.** Serialize only approved event fields.
   `rsvp.updated` remains limited to the host and affected member.
   WebSocket payloads omit exact venue address, directions, venue or area
   coordinates, cancellation reason and chat text (INV-20 and D-08).
   Propose a safe final `activity.cancelled` invalidation for sockets already
   subscribed to the room. After that the room leaves the live subscription.
   The T-W4.01 REST endpoint still provides permitted cancelled history for
   the host and holders of the withdrawn valid seats. For new ordinary chat
   messages, propose a `chat.message_created` signal carrying the activity
   and message IDs through the transactional outbox. REST returns the body. Commit must precede
   each wakeup and rollback must leave neither an event nor a wakeup. Mute controls W5
   notifications and has no effect on WebSocket fanout.
   After commit, wake the existing dispatcher using the mail dispatcher's
   best-effort wakeup pattern. The current one-minute Beat scan is the fallback.
   Keep reconnect independent of event replay. T-W4.03 will add the other system-message
   producers, including claimed-gear renames, and schedule the purge.
   Use an account-scoped Web connection with jittered 1 to 30 second backoff,
   new tickets on reconnect, quiet handling of brief outages, existing focus refetch,
   lazy loading, event-ID deduplication, and REST catch-up via
   `messages?after=`. Close and discard connection state on account switch.
   Update `docs/api/websocket.md`, generated contracts and the Vite local
   proxy. Use a portable Nginx ZIP in a temporary directory and remove it after testing. Use it to verify Upgrade and token-safe logs.
   Production Nginx configuration stays in T-W8.06.

4. **Separate read/mute lock fix.** In
   `backend/src/gatherx/modules/chat/service.py`, take `FOR SHARE` on the
   activity for `read_through` and `mute`. Keep the lock through the access
   check and write. In the chat repository, create state race-safely using
   its existing (activity_id, user_id) primary key and serialize writes on
   only that state row. Keep the read marker monotonic and avoid overwriting a
   concurrent mute. Keep `send` on the activity's `FOR UPDATE` lock so
   cancellation and send still serialize. No schema change for this fix.

## Validation

- Ticket acceptance and errors: valid Web cookies with Origin and CSRF, wrong or
  missing CSRF, invalid Origin, expired tickets and concurrent reuse against two
  processes. Verify no ticket leaks through successful or denied upgrades or
  through Nginx logs.
- Two real API processes, PostgreSQL and Redis: a change on one process reaches
  a socket on another. Test joining a new room while connected and loss of one
  room without affecting another. Test voluntary leave, host removal, an expiry
  boundary with a delayed worker, host cancellation, logout and late delivery.
  Assert the actual payload omits address and coordinate fields, including
  events for private activities and cancellation. Verify the Android route's
  existing contract independently.
- Two real PostgreSQL connections: hold one member's transaction after it has
  acquired its activity share lock and its read-state row. A second member's
  first read must commit before the first transaction releases its locks. Test
  the same account's simultaneous read/mute and prove that markers do not move
  backwards. Race cancellation with the shared lock, then verify permitted
  readers still see a read-only room and sending gives 409. An ineligible
  reader remains denied.
- Web checks: reconnect and deduplication, new ticket each attempt, account
  switch and late events, and REST catch-up. Run the backend and Web suites,
  regenerate the client, and rerun the local W3 real-stack journey because this
  task changes how RSVP and cancellation reach connected clients. Remove the
  isolated database after success. Monitor foundation and Web CI on the PR.
- Record the known 375 px light invite-suite timeout on overloaded local runs
  in PLAN.md. Investigate if CI reproduces it.

## Approved owner decisions

1. **Logout scope.** Bind the socket to the existing refresh-token family.
   Signing out closes all tabs using that family. Separate sessions on other
   devices stay connected. This matches current logout semantics.
2. **Cancellation signal.** Existing subscribers receive one minimal
   `activity.cancelled` invalidation, then lose live access to the room.
   An eligible member still opens the archived chat through REST.
3. **New-message signal.** Start emitting `chat.message_created` in T-W4.02
   with identifiers only. Keep message text behind authenticated REST.
   Use the existing transactional outbox and wake the dispatcher after commit.
   Keep the one-minute scheduled scan as the fallback if the wakeup fails.
4. **First Web consumer.** Use the signed-in activity detail page to invalidate
   its detail and RSVP queries and cover the connection end to end. T-W4.04
   adds the chat route and composer. The nine Refined Mono decisions stay
   separate from the socket and lock work.

## Checklist

- [x] Record owner decisions before implementing.
- [x] Implement and verify tickets, the shared subscriber, browser recovery and the read/mute locks.
- [x] Verify two API processes, the portable Nginx proxy and the W3 real-stack journey.
- [x] Remove the temporary Nginx directory and the successful real-stack database.
- [ ] Push, open the PR and confirm both CI jobs.
