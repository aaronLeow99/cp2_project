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
Chat, grouping and announcement event contracts follow with their producers.
