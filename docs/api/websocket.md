# Activity WebSocket

Connect to `/ws/activities/{activity_id}` using an access cookie from the
configured Web origin or a native `Authorization: Bearer <access-token>` header.
The activity owner and participants with confirmed or offered seats can connect.
Browser connections must use the configured Origin. URL query parameters are
rejected. The socket carries server events only.

```json
{
  "event_id": "00000000-0000-4000-8000-000000000001",
  "event_type": "activity.updated",
  "event_version": 1,
  "activity_id": "00000000-0000-4000-8000-000000000002",
  "occurred_at": "2026-12-08T12:00:00Z",
  "payload": {
    "activity_id": "00000000-0000-4000-8000-000000000002",
    "status": "published",
    "version": 3
  }
}
```

Each payload includes `activity_id`, the aggregate `version`, and its `status`.
`activity.updated` covers publishing, editing and completion. `activity.cancelled`
reports the cancellation. `rsvp.updated` also includes `rsvp_id`, `user_id`, and
`reason`. The owner and the participant concerned can receive that event. A socket
that has lost its seat may receive its final RSVP update or a cancellation event
before it closes. The server checks access before forwarding events and while idle.

Use `event_id` for deduplication. Treat events as signals to refresh REST state.
After connecting or reconnecting, refetch through REST because Redis Pub/Sub has
no replay. A failed handshake returns HTTP 403. After a successful handshake,
close code 1008 indicates expired authentication or lost access. A temporary
broker or database outage closes an open connection with code 1013.

The TypeScript envelope lives in `frontend/shared/schemas/src/events/activities.ts`.
Chat and announcement event contracts follow with their producers. Teams have no event (ADR 0030).


## Web and App multiplexing

A signed-in browser posts to `/api/v1/ws-tickets` with its Web CSRF header and
cookies. The response contains a single-use `ticket` with a 30-second lifetime.
Connect to `/ws/me?ticket=...` from the configured Origin with the same browser
session. Keep the ticket in memory until upgrade. Log the URI without arguments.
The gateway rejects missing, expired, used or mismatched tickets before upgrade.

The App posts to the same endpoint with `Authorization: Bearer <access token>`
and a JSON body of `{"refresh_token":"<refresh token>"}`. Both tokens must
belong to the same live login. Connect to `/ws/me?ticket=...` with the returned
ticket. The ticket records the credential type at issuance. A browser ticket
still requires the configured Origin and the same cookie session. An App ticket
requires only the single-use ticket at upgrade. Both paths recheck the session.

The socket multiplexes the host's activities and the user's confirmed or live
offered seats. A text `ping` frame receives `{"type":"pong"}`. Each server event
has the same version 1 envelope shown above. Activity and RSVP updates retain
their structured state. RSVP updates go to the relevant host or participant.
The other Web payloads are:

| Event | Payload | Effect |
|---|---|---|
| `activity.access_changed` | `activity_id` | Invalidate state after leave, removal or offer expiry and drop that live room |
| `activity.cancelled` | `activity_id`, `status`, `version` | Invalidate state and drop that live room. Eligible viewers can still open the cancelled REST history |
| `chat.message_created` | `activity_id`, `message_id` | Fetch the message through authenticated REST. A poll is announced the same way. Mute has no effect on this event |
| `chat.poll_updated` | `activity_id`, `message_id`, `revision`, `voters`, `options` (`id`, `votes`) | A poll's counts changed: a vote, a change, a withdrawal, or votes dropped when a member's seat ended. Apply it when `revision` is newer than the one you hold, otherwise ignore it; refetch the message for the viewer's own vote. Counts only, never who voted. Mute has no effect on this event |
| `notification.created` | `activity_id`, `notification_id`, `user_id` | A new in-app notification for this user (T-W5.02). Read `GET /api/v1/notifications` again for its text and the unread count. Sent to every tab of that user only, also after they lost the activity's room (removal, cancellation), and to no one else. No content |

Chat creation records its event in the same transaction. The browser can
receive an event only after commit. Effects such as venue updates are signals
to refetch. Payloads omit precise addresses, coordinates and directions,
cancellation reasons and message text. Chat and notification events use the
multiplexed route on both clients. `notification.created` is queued in the same transaction as its in-app row
and only when the row is new, so a repeated outbox event publishes nothing. Poll text, options and the viewer's own vote are read through REST.

Logout closes sockets for the revoked refresh-token family with 1008. A
password reset or account deactivation revokes all of the account's sessions. A
password change revokes every session but the one that made it.
The next API request with an old access token returns 401. Sockets validate
before event delivery and check for revocation during idle periods as a
fallback when the broker signal is missed. An open connection with a broker or
database failure closes with 1013. A tab
uses a fresh ticket with exponential backoff and jitter on reconnect, without
an outage banner. Refetch authoritative REST state after connecting and on
browser focus. Use the message cursor to catch up when the chat UI subscribes
in T-W4.04. Redis Pub/Sub offers no replay.
