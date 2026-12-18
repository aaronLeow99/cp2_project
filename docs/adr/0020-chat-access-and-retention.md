# ADR 0020: REST chat access, unread state and retention

- Status: Accepted (owner, T-W4.01)
- Extends ADR 0016 (activity cancellation) and ADR 0019 (gear rename announcements).

Published activities have a chat. The host, confirmed participants and holders of an offer
strictly before its expiry can read the full retained timeline. A member's first eligible
RSVP sets the initial unread boundary. Rejoining preserves that boundary and any later read
marker. Leaving, host removal or offer expiry revokes active access without waiting for a
worker. A chat state row never grants access. Chat list projections derive access and messages
in one snapshot; per-activity requests take the activity lock before checking the RSVP.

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
