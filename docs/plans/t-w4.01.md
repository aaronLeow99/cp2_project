# T-W4.01 Chat API

Status: in review. Base: main `a4fd40b` (PR #22). Branch: `web/t-w4.01`.

## Goal and existing code

Deliver the REST chat foundations from system design sections 6.4, 9.3 and 15.4,
INV-19 and INV-22. There is no chat module yet. Activities and RSVP already own the
activity-row lock and the confirmed-or-live-offer predicate used by gear and legacy WebSocket.
Reuse those service boundaries and the existing cookie, CSRF, ErrorEnvelope and throttling
infrastructure. The chat module owns its tables and message policies.

## Milestones

1. **Storage and API.** Append migration 0026 for `chat_messages` and `chat_user_state`.
   Store the message kind, plain-text body, sender and system fields, an activity timeline index
   on `(activity_id, created_at, id)`, and the unique `(user_id, client_message_id)` key.
   Store read markers and mute settings per account and activity, lazily. These rows grant
   no access. Mount the documented `GET /chats`, `GET/POST /activities/{id}/messages`,
   `POST /activities/{id}/chat/read` and `PUT /activities/{id}/chat/mute` routes.
   Use keyset pagination and a forward cursor for reconnect. Reject cursors and read markers
   belonging to another conversation. Return the last message and unread count without
   per-conversation queries. Advance read markers monotonically. Keep mute scoped to chat
   notifications, with expiry or explicit unmute. Regenerate OpenAPI and the shared client.

2. **Authorization and lifecycle (INV-19).** Only the activity host, confirmed members and
   offered members with `offer_expires_at > now()` may read or send in an active chat. A host
   qualifies without taking a place. Waitlist, invitation preview, prior RSVP and global roles
   grant no chat access. Check membership on list, history, send, read and mute. Compare
   visibility for existing error behavior: 401 for signed-out clients, 403 CHAT_NOT_ALLOWED
   for a visible conversation the requester cannot use, and the same 404 as a missing reference
   for a hidden activity. Keep draft conversations private and open chat on publication.
   - Filter the list and its private projections in one snapshot. For per-activity operations,
     use the existing activity-row lock before checking RSVP eligibility and accessing data.
     Reads can take a shared lock and mutations use the existing exclusive order. Use one
     cutoff time after taking the lock. After a leave or host removal commits, the next
     request loses history, send and state access immediately, including idempotent
     retries. An expired offer loses access before its worker runs. T-W4.02 reuses this
     rule for subscription and delivery.
   - Apply the approved lifecycle in the REST guards from the first release: a cancelled chat
     is read-only, also read-only from seven days after scheduled end, and unavailable at
     the 30-day cutoff. Each read-only conversation is still filtered by current member access.
     The host and participants whose valid seat or live offer was withdrawn in this
     cancellation can read the retained timeline. Previous exits and host removals remain
     revoked; a stale offer or waiting list entry does not become a cancellation grant.
   - Eligible members may read all retained history. The first eligible seat or offer
     sets the unread baseline. On rejoin keep the previous read marker and baseline.
     Read-marker and mute changes affect only the reader's state.

3. **Plain text, idempotency and abuse controls (INV-22).** Require a nonblank text body
   of at most 1,000 characters; keep inline text and line breaks as text. The member API
   only accepts messages of kind text. Return literal text in JSON and document that
   T-W4.04 renders text nodes. T-W4.05 uses the same plain-text rule for poll questions
   (1 to 200 characters) and options (1 to 80) and returns options as structured fields. Test
   literal angle brackets, Markdown-shaped text, whitespace and character bounds.
   - An identical retry for the same activity and sender returns the original message.
     A reused client message ID with a different body or activity returns 422. Use the
     database key for concurrent requests. Apply Redis sliding windows of 10 messages per
     10 seconds per account and activity and 20 per minute per account across all rooms.
     Return 429 with localized retry-later copy for the W4.04 composer. Match retries by client message ID so they use
     a single quota entry. Run the Redis operation outside SQL transactions, and
     recheck access under the activity lock before committing. Test 429, key isolation,
     and a send competing with leave or removal on two PostgreSQL connections.

4. **Retention and system messages.** W4.01 enforces the 30-day visibility cutoff at the
   API and implements a bounded, idempotent chat-owned purge operation with cutoff tests.
   T-W4.03 wires the operation into the existing daily worker task. Select expired activities
   using the approved cutoff anchor, delete each batch of messages and reader state in a
   transaction, and cascade future polls/options/votes from their messages. Coordinate with
   the activity lock to reject late writes and test retries, boundary timestamps, and that
   attendance and research data are untouched. The chat disappears at the cutoff even if
   the nightly worker has not run.
   - T-W4.01 writes the single cancellation notice in the activity cancellation transaction.
     It carries the activity cancellation reason if one was provided (T-W3.03).
     T-W4.02 wires real-time notification and rechecks authorization before delivery.
     T-W4.03 adds the idempotent outbox-to-chat consumer and composers for join, leave,
     time and venue changes, and the approved rename of claimed gear.
     The gear module records the rename event in its transaction through the outbox
     helper, and the worker calls the chat service to write the system message. Use one
     message per source event and a structured code with safe parameters, excluding exact
     addresses and coordinates (INV-20). T-W4.04 localizes the system code. Delayed
     events cannot recreate a purged conversation; the cancellation notice may be the
     final server-authored message.

## Validation

Run the migration from empty and down to 0025 on PostgreSQL. Add the roadmap INV-19
property matrix over roles, RSVP statuses and expiry, and integration coverage for history,
timestamps, authorization, pagination, Redis limits, read and mute, and purge. Run full
backend and Web suites, lint and type checks, and regenerate the client. Rerun the W3
real-stack journey if the PR changes RSVP, waitlist, share or attendance behavior, then
record its result and clean up its isolated database per AGENTS.md. No extra CI job is
needed for this REST task.

## Owner decisions

1. Current members read all retained history. First entry starts at that entry's
   timestamp; a rejoin preserves the existing read position.
2. Retention starts at actual cancellation, or at scheduled end for normal activities.
3. Cancellation makes chat immediately read-only and inserts its notice. The host and
   holders of a valid seat lost during cancellation retain read-only access until expiry.
   A normal activity stays writable for seven days after scheduled end.
4. Use per-room and per-account sliding rate limits, with 429 for excess messages.
5. Resolve the nine remaining Refined Mono comparison items before T-W4.04.

## Checklist

- [x] Record the owner's decisions.
- [x] Implement REST chat, text rules, membership and retention foundations.
- [x] Run contract, membership, migration, concurrency and local W3 real-stack checks.
- [ ] Confirm full regression checks on the PR.
- [x] Update PLAN.md.
- [ ] Confirm both CI jobs and owner merge.
