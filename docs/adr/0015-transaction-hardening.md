# ADR 0015: Lock order and table ownership

- Status: Accepted 2026-12-13 (owner). Note (D-45, owner 2026-12-26): the research consent UI/flow
  (T-W8.08) and formal online pilot will not be built; existing backend consent locking and
  snapshot reuse code remains untouched for now.
- Changes: `system_design.md` 3.4 -> 3.5 and the T-W2.07 roadmap.

## Context

The RSVP overlap constraint can make concurrent writes for the same user wait on
one another. Join previously locked the user before its activity, while a
promotion or reschedule could only identify the users after locking its activity.
Running independently on those paths also allowed exclusion checks to deadlock.

Recommendation snapshots contain research data. Withdrawal and new snapshot
writes need a common lock, and repeated requests can reuse the snapshots.

## Decision

1. **L1.** Take at most one activity row lock, before any RSVP user advisory lock.
   Acquire all needed user locks up front in ascending signed key order, then
   change the RSVPs. Joins and accepts lock the actor. Promotions lock waiting
   users. A time edit locks all active RSVP users. A capacity increase locks
   waiting users before it promotes. Withdrawals, attendance writes and reminder
   reads do not add occupied entries or change their time ranges.
2. On SQLSTATE `40P01`, the affected RSVP and activity write services roll back
   and retry once. A second deadlock follows the existing error handling.
   Reading attendance takes an ordinary activity read.
3. Each table is written through its owning service. The outbox provides the
   insertion API. The existing RSVP, notification and check-in SQL producers
   move to that API in T-W7.05.
4. Superseding ADR 0014's unconditional snapshot writes, only active research
   consent allows request, candidate and impression storage. The serve
   transaction holds shared locks on the active consent records. Withdrawal uses
   a write lock on the same records and deletes the snapshots in its transaction.
   Store a request at most once per user and parameter hash in ten minutes while
   its served activities are still eligible. Views are read fresh when reusing it.
5. Route email to a dedicated Celery queue on the existing worker. Send a
   best-effort kick after the token transaction commits and keep a Beat fallback.
   A daily task removes expired tokens and receipts and old terminal work records.
   Attendance and research tables are outside that job.

## Consequences

Concurrent join calls on different activities wait for the same user key. The
exclusion constraint still decides conflicts. Corrections from a host or a
promotion may wait for a concurrent join. Sorted acquisition prevents a cycle
when two activities need overlapping sets of user locks.

Participants without consent receive recommendations with null impression IDs.
The research consent interface requires ethics-approved text and is scheduled
before pilot readiness.
