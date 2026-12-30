# ADR 0016: Activity cancellation and host removal

Status: accepted for T-W3.03 by the owner. Note (D-45, owner 2026-12-26): pseudonymised research
exports will not be built; `cancelled_after_start` and host-removal semantics stay in place.

## Decision

- Store the optional plain-text reason on the activity in the cancellation transaction.
  Web requires 1 to 300 trimmed characters. A legacy client may send only the version
  before the start. Show the reason to viewers who can read the signed-in cancelled
  detail. Omit it from share previews, Open Graph, iCalendar, events and logs.
- After the start and strictly before the attendance deadline, cancellation requires
  an explicit declaration that the activity did not take place and a reason. Reject it
  once there is a check-in or host verification. Record whether cancellation was after
  the start so research export can distinguish this outcome without exporting free text.
- A published activity keeps its category and currency. Once a non-host participant
  has confirmed, the fee may stay the same or decrease.
- Host removal is a distinct, pre-start RSVP withdrawal. It blocks self-rejoin and is
  excluded from participant-cancellation features and attendance targets in RQ2.
- The address, membership decision and payment-note permission in an activity
  response come from one database snapshot. A label-finalisation worker must match
  the current schedule version even when the deadline has not changed.
