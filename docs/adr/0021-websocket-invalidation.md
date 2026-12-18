# ADR 0021: Browser WebSocket invalidation

- Status: Accepted (owner, T-W4.02)
- Extends ADR 0020 with Web delivery and cancellation behavior.

The Web ticket binds a 30-second, single-use Redis grant to the authenticated
refresh-token family. The upgrade verifies the browser origin and cookie session.
Logging retains the upgrade path and request ID with query arguments removed.
Each API process shares its Redis subscriber across browser connections. The
connection multiplexes live host, confirmed and unexpired offer memberships.
It checks access and session status before dispatch. Offer deadlines are
enforced even when the worker is behind.

Exiting, removal or offer expiry produces one activity ID invalidation for the
affected subscriber before the room is dropped. Cancellation produces one
minimal `activity.cancelled` invalidation before the room is dropped. The
authenticated REST history continues to apply the cancellation read grants
from ADR 0020. Logout targets the current refresh-token family across API
processes. A fresh login on another device uses a separate family.

For each new text message, the chat service records the message and its
`chat.message_created` outbox event in one transaction. The event carries
identifiers. After commit the server tries to wake the existing dispatcher.
The scheduled dispatcher can pick up the event if this fails. Muting prepares
the future notification preference. It has no effect on live fanout. REST
is authoritative on reconnect and browser focus returns.

The activity row share lock protects authorization for read markers and mute
while an individual state row lock orders changes by the same account.
Message sending takes the exclusive activity row lock, as does cancellation.
