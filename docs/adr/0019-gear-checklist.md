# ADR 0019: Gear checklist limits, timing and renamed claims

- Status: Accepted (owner, T-W3.07)
- Extends ADR 0011

An activity holds at most 30 checklist entries, of which at most 20 are shared. Labels
are 1 to 60 characters of plain text after trimming. Names are unique across both kinds,
case-insensitively. The kind stays fixed. The optional `gear_items` on activity creation
uses the existing account-scoped idempotency key. The activity and initial items are
written in one transaction through the gear module. Omitted and empty lists keep the
existing create fingerprint.

The host edits the definitions in a draft or before a published activity starts. The host,
confirmed participants and participants with a live offer may tick personal items and
claim or release shared items while published and before the scheduled end. At kickoff
the definitions freeze. At end or cancellation the checklist is read-only for viewers
who still qualify. The host qualifies without a seat. Claim changes use the activity row
lock and the unique item key (INV-19, INV-28).

A rename leaves the claim with its original member and increments the label version.
The interface shows **Modified** to that claimant until their browser displays the
badge and acknowledges that revision. Acknowledging an older revision leaves a newer
rename unread. Deleting a claimed item requires Web confirmation naming the claimant.
Only the claimant can release a live claim. T-W4.03 adds the chat system message when
an already claimed item is renamed.

The activity and RSVP owners supply the membership policy. The gear module owns the three
gear tables and discards revoked or previous-booking state in projections. An eligible
member can replace a stale claim before the worker runs. The RSVP outbox consumer reconciles
older gear state after exit, removal or expiry, keeping any new state after rejoin. The
daily retention task deletes lists 30 days after the activity ends or is cancelled.
