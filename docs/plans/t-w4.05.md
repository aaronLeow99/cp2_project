# T-W4.05 Group polls

Status: PR 1 (backend) merged (PR #30, `11636fe`). PR 2 (web) in review. Base: main `11636fe`.
Branches: `web/t-w4.05-backend`, `web/t-w4.05-web`. PR 2's plan is the last section of this file.

Owner-approved 2026-12-18 (answers to questions 1 to 7, plus one change: a member who loses a
seat loses their votes). Why: ADR 0011 decision 5 and its addendum. What: system design 6.4, 9 and
INV-19, INV-22, INV-27.

## Owner decisions

1. Follow ADR 0011, not the prototype: single choice, always anonymous, no early close, 2 to 6
   options, counts shown with a bar. No multi-select, anonymity switch, host "close poll" button,
   percentages or tap-again-to-withdraw gesture.
2. A vote can be withdrawn (`DELETE .../vote`). Same limits as voting. Nothing is recorded.
3. Starting a poll and voting need exactly the access that sending text needs (INV-19): the host,
   confirmed members and holders of an unexpired offer. A waitlisted user cannot.
4. Deadline presets only (none, 1 hour, 24 hours, "before the activity starts", the last only
   while the activity has not started). The server stores one absolute `closes_at`, at least 5
   minutes ahead and no later than the time the chat turns read-only. Presets are a UI matter; the
   API accepts any `closes_at` inside those bounds.
5. Results are visible to every member at any time, before voting too. Never voter identities.
6. API additions all approved: the two endpoints plus `DELETE .../vote`, `Message.poll`,
   `kind = poll`, event `chat.poll_updated`, error `POLL_LIMIT_REACHED` (409), migration 0028.
7. Two PRs, backend first. New files approved: `chat/polls.py` and migration 0028 (backend);
   `PollCard.tsx` and `PollDialog.tsx` (web).
8. **Change (owner):** a member who loses a seat (leaves, is removed, or an offer expires) loses
   their votes in every poll that has not ended. Details below. This replaces the earlier proposal
   "votes of leavers stay".

## Behaviour

- **Create.** `POST /activities/{id}/polls` with `client_message_id`, `question` (1 to 200),
  `options` (2 to 6, each 1 to 80, no duplicates after case folding) and optional `closes_at`.
  Question and options are literal plain text (same rule as a message body: not blank, no control
  characters other than tab and line breaks). Idempotent by `client_message_id`; the same payload
  returns the same message, a different one is 422. Counts toward both chat rate windows. At most 5
  open polls per activity (`POLL_LIMIT_REACHED`, checked under the activity lock). Announced with
  `chat.message_created` like a text message.
- **Vote.** `PUT /activities/{id}/polls/{message_id}/vote` `{option_id}` creates or changes the
  vote; `DELETE` withdraws it. Both return the poll view. Voting the same option again changes
  nothing. Errors: `CHAT_NOT_ALLOWED`, `CHAT_READ_ONLY` (cancelled, or 7 days after the end),
  `POLL_CLOSED` (after `closes_at`), 422 for an unknown poll or option.
- **Ended.** A poll has ended when `closes_at` has passed, the activity is cancelled, or the chat
  is read-only. Its result stays visible and frozen.
- **Result.** Per option: label and vote count. Also `voters`, `closes_at`, `closed`,
  `my_option_id` and `revision`. Never who voted for what, not even to the host.
- **Revision.** `chat_polls.revision` starts at 0 and goes up by 1 whenever the counts change
  (vote, change, withdrawal, or votes dropped for a lost seat). Clients ignore an event older than
  the revision they hold.

### Lost seats (owner change)

A vote counts only while its voter holds a live seat since the vote was made, or is the host.

- **Read time (does not wait for the worker).** For a poll that has not ended, a vote is counted
  only if the voter is the host or has a live seat now (confirmed, or an offer with
  `offer_expires_at > now`) and the vote's `updated_at` is not before that seat began
  (`queued_at`, the same rule gear uses). So an offer that expired is not counted before the
  worker has run, and a stale vote from an earlier seat is never counted after a rejoin.
- **Consumer.** The existing outbox consumer for `rsvp.updated` (status `cancelled`, `withdrawn`
  or `expired`) also calls the chat. In one transaction under the activity lock, for every poll of
  that activity that has not ended, it deletes that user's vote when it is older than their
  current seat (all of them when they hold no seat), adds 1 to the revision of each poll it
  changed and queues `chat.poll_updated` for it. Polls that have ended are not touched.
  Host removal is a cancellation with reason `removed_by_host`, so it takes the same path.
- **Redelivery.** A second delivery finds nothing to delete, so it changes no revision and queues
  no event; the event key is `{message_id}:chat.poll_updated:{revision}`.
- **Rejoin.** The new seat starts a new vote history: the user can vote again, and a late
  consumer run never deletes a vote made after the rejoin.

## Data and API

Migration `0028_chat_polls` (append only; upgrades from an empty database):

- `chat_messages.ck_chat_messages_kind` also allows `kind = 'poll'` (a user, a client message id,
  the question in `body`, no system fields), and `body` is at most 200 characters for a poll.
- `chat_polls(message_id PK -> chat_messages ON DELETE CASCADE, activity_id -> activities ON
  DELETE CASCADE, closes_at NULL, revision int NOT NULL DEFAULT 0)`, index on `activity_id`.
- `chat_poll_options(id PK, message_id -> chat_polls CASCADE, position 0..5, label <= 80)`,
  `UNIQUE(message_id, position)`, `UNIQUE(message_id, label)`, `UNIQUE(message_id, id)`.
- `chat_poll_votes(message_id, user_id -> users CASCADE, option_id, voted_at, updated_at)`,
  `PK(message_id, user_id)` (INV-27), and a composite foreign key
  `(message_id, option_id) -> chat_poll_options(message_id, id)` so an option always belongs to
  its poll.
- The chat purge already deletes `chat_messages`; the cascades remove polls, options and votes
  with them (30 days after the end or cancellation).

API (all additive; the frozen Android app is unaffected because `Message.poll` is nullable):

| Change | Detail |
|---|---|
| `POST /activities/{id}/polls` | 201 `Message` with `poll`; 409 `POLL_LIMIT_REACHED`, `CHAT_READ_ONLY`; 429, 503 as for messages |
| `PUT /activities/{id}/polls/{message_id}/vote` | 200 `Poll`; 409 `POLL_CLOSED`, `CHAT_READ_ONLY` |
| `DELETE /activities/{id}/polls/{message_id}/vote` | 200 `Poll`; same errors |
| `Message.kind` | adds `poll`; `Message.poll: Poll \| null` (options with counts, voters, `closes_at`, `closed`, `my_option_id`, `revision`) |
| WebSocket `chat.poll_updated` | payload `activity_id`, `message_id`, `revision`, `voters`, `options: [{id, votes}]`. Counts only. Delivered to the room like `chat.message_created`; mute has no effect |
| Error `POLL_LIMIT_REACHED` | 409, the sixth open poll |

Message pages add a fixed number of queries whatever the page size: polls, options, the host and
the seats (only when a poll on the page is open), and the votes (counted in SQL for a poll that has
ended). A poll counts as
unread and as the chat list preview, like text (`_listed`), and its sender is named like a text
sender.

## Files

- `database/migrations/versions/0028_chat_polls.py` (new)
- `backend/src/gatherx/modules/chat/polls.py` (new): poll queries, counting, the lost-seat rule
- `backend/src/gatherx/modules/chat/{models,schemas,exceptions,repository,service,router}.py`
- `backend/src/gatherx/realtime/{schemas,multiplex}.py`, `worker/dispatch.py` (consumer call)
- `docs/api/{openapi.json,websocket.md}`, `frontend/shared/api-client` (regenerated)
- `docs/architecture/system_design.md` 3.17, `docs/adr/0011-badges-gear-polls.md` addendum,
  `docs/plans/web-roadmap.md`, `PLAN.md`
- Tests in `tests/backend/integration/test_rsvp_transactions.py` (next to the chat tests, same
  `Schedule` fixture and `Clock`), `test_migration_0028.py`, and a concurrency test in
  `tests/backend/concurrency/test_rsvp.py`

## Decision log

- Reuse `activities.gear_activity` (row lock, status, end) and `rsvp.gear_seats` (live seats with
  the seat start) instead of adding helpers; their names say gear, the behaviour is the shared
  membership rule. A rename is not part of this task.
- The consumer judges "has not ended" at processing time (`chat_service._now`), like the gear
  consumer, not from the event's time.
- Known limit: a poll that ends (deadline, activity cancelled) in the seconds between a seat
  ending and the consumer running keeps that vote, because the ended poll is no longer touched.
  Closing it needs the seat-end time in the `rsvp.updated` payload, a change to an existing event.
  Not done; reported in the PR.
- `votes` carry `voted_at` (first vote) and `updated_at` (last change). The lost-seat rule uses
  `updated_at`, so a change made after a rejoin is a valid vote.
- Account deletion (T-W7.02), corrected 2026-12-24: the user row stays, so the foreign key never
  cascades. Votes in open polls are deleted and the counts updated; votes in ended polls stay,
  so the result does not change (INV-27, ADR 0028).
- Research (O1): not research data. Votes are never read by experiment, prediction, recommend or
  grouping, never in exports, and never written to logs or analytics events.

## Tests (PR 1)

- INV-22: literal `<b>`, Markdown and control characters in question and options.
- INV-19 and creation: a waitlisted user and an expired offer cannot start or vote; the host and a
  live offer can; a duplicate `client_message_id` returns the first poll; the sixth open poll is
  `POLL_LIMIT_REACHED` and a closed one frees a slot; two concurrent creations at the limit leave 5.
- INV-27: vote, change and withdraw; the same option twice leaves the revision; `POLL_CLOSED`
  after the deadline; `CHAT_READ_ONLY` after cancellation; concurrent votes by one user leave one
  vote.
- Lost seats (owner): after a member leaves, the count drops; the same for a host removal; an
  offer that has expired is not counted when read before the worker has run; an ended poll
  (deadline, cancelled activity) keeps its result; delivering the event twice removes one vote and
  queues one event; after a rejoin the member can vote again and a late consumer run keeps that
  vote; the host's vote is never dropped.
- Realtime: `chat.poll_updated` reaches members only and carries no voter identity.
- Migration 0028 from an empty database; the purge removes polls, options and votes.

## Checklist

- [x] Plan saved (this file)
- [x] Migration 0028 and models
- [x] Create, vote, withdraw, message pages with `poll`
- [x] Lost-seat rule: read time and consumer
- [x] `chat.poll_updated` through the outbox and the web socket
- [x] Docs: system design 3.17, ADR 0011 addendum, websocket.md, roadmap, PLAN.md
- [x] OpenAPI and shared client regenerated, web checks still green
- [x] `make lint test` green, CI green, PR description given to the owner

# PR 2: the web

Owner-approved 2026-12-18 together with PR 1 ("按已批准的计划做"). The API is the one PR 1 shipped;
`frontend/shared/api-client` already has the poll types, so no client regeneration is planned.

## What the owner sees

- **Message box.** A "Start a poll" icon button before the text field (not in a read-only chat). It
  opens a dialog: question, 2 to 6 options (add and remove rows), a deadline preset. No
  anonymity switch, multi-select or date-time picker (decision 1 and 4).
- **Deadline presets.** No deadline, in 1 hour, in 24 hours, and "before the activity starts" only
  while the start is more than 6 minutes ahead (the server wants 5; one minute of margin for the
  device clock). The page turns the preset into one absolute `closes_at` when the form is sent.
- **Poll card** in the room, in place of the text bubble (the sender line and the time stay). The
  question, then the options as a radio group with the count as text and a bar behind it (the bar
  is `aria-hidden`; the count carries a "votes" unit for screen readers). The total and "Votes are
  anonymous." The deadline as "Closes Sun, 20 Dec 21:00" in Malaysia time. Choosing an option votes
  at once and shows the choice while it is saved; choosing again does nothing; "Withdraw my vote"
  is a separate button. A closed poll, or any poll in a read-only chat, is frozen and says so.
- **Deadline.** At `closes_at` plus one second the card asks the room to be read again, a few more
  times if the server clock is behind; the result is the server's. A vote that comes back
  `POLL_CLOSED` or `CHAT_READ_ONLY` does the same.
- **Live.** `chat.poll_updated` changes the counts in the cache only when its `revision` is newer
  than the one held; the viewer's own choice comes from their own answers. After a socket
  reconnect, a room that holds a poll is read again (counts may have changed while away).
- **Chat list.** A poll is the preview "Poll: question" (text, no sender) and counts as unread
  (the server already does).
- **Errors.** `POLL_LIMIT_REACHED`, `POLL_CLOSED`, `CHAT_READ_ONLY` and 429 each have their own
  text; anything else says the poll could not be started, or the vote saved.
- **Text.** Question and options are text nodes everywhere (INV-22): the card, the dialog preview,
  the list and the notices.

## Files

- New (approved): `features/chat/components/PollCard.tsx`, `PollDialog.tsx` (+ their tests).
- Changed: `features/chat/{api,timeline,useChatRoom}.ts`, `components/{ChatRoom,Composer,
  MessageRow,ChatList}.tsx`, `features/realtime/socket.ts` (the event carries its payload, which a
  listener must check), `frontend/shared/schemas/src/{fields,messages,events/activities}.ts` (the
  form schema, two messages, the event type), `frontend/shared/i18n/{en,zh-CN,ms}/{chat,errors}.json`
  and `review.json` (every new ms key).
- Decision: the poll form schema went into the existing `fields.ts` instead of a new file in the
  schemas package, because only `PollCard.tsx` and `PollDialog.tsx` were approved as new files.
- Tests: `timeline.test.ts`, `api.test.ts`, `lib/schemas.test.ts`, component tests for the card and
  the dialog, and `e2e/chat.spec.ts` (start, vote, change, withdraw, live counts and stale events,
  deadline, closed, read-only, list preview, keyboard, zh-CN and ms, axe at 390 and 1440 px in
  light and dark, and poll screenshots).

## Checklist

- [x] Plan appended (this section)
- [x] API calls, timeline helpers, realtime and cache
- [x] `PollCard`, `PollDialog`, composer entry, list preview
- [x] en, zh-CN, ms (ms keys in `review.json`)
- [x] Unit, component and e2e tests; axe; screenshots (390 and 1440 px; en, zh-CN, ms)
- [x] PLAN.md: W4 wrap-up note, rename note in Known issues, session log
- [ ] CI green, PR description given to the owner
