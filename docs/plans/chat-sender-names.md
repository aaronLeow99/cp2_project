# Chat sender names (small backend task before T-W4.04)

Owner decision, 2026-12-18. T-W4.04 needs the sender's name and whether the sender hosts the
activity. Messages carry only `user_id`, and the roster (`GET /activities/{id}/rsvps`) is
host-only and has no `user_id`, so the web cannot derive either.

## Scope

1. `Message` gains two fields (additive, the client is regenerated):
   - `sender_name: str | null`: the display name of the sender, read from `users` when the page is
     read, never stored. Null for system messages. Null for a text message whose sender account
     is gone (no account deletion exists yet; the web shows "Deleted user"; T-W7.02 acceptance).
   - `sender_is_organiser: bool | null`: true when the sender is the activity's host. Null for
     system messages.
2. Who can read it: exactly who can read the chat history. No new permission. A user who cannot
   read the chat gets the same 403 or 404 as before and never sees a name.
3. A member who left or was removed keeps their name on old messages (owner choice (a)).
4. Cost: one batched name query and one host query per page, not one per message. Applies to
   history, the send response, replays, and the `last_message` of the chat list.
5. Cancellation: after the transaction commits, wake the outbox dispatcher (`kick_activity_events`)
   so the cancel notice appears at once. Done in the first commit.
6. Docs: PLAN.md marks UI align 2 done; W6 acceptance (superseded 2026-12-19: names stay real inside an activity, so
   these fields never show a placeholder; see T-W6.01) and T-W7.02 acceptance (deleted account shows a placeholder).

## Layering

`chat` sits above `users` and `activities`, so it calls `users.service.get_display_names` and a
new `activities.service.organiser_ids(session, ids)`. No new imports of other modules' internals.

## Tests

- Host message: `sender_is_organiser` true; a participant's: false.
- A rename shows the new name on old messages.
- A member who left keeps the name on old messages.
- A non-member cannot read messages and so gets no names.
- System messages have both fields null.
- The number of queries for a page is the same for 2 and for 40 messages.
- Cancellation wake-up after commit (first commit).
