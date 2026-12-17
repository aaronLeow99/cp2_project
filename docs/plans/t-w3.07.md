# T-W3.07 Gear checklist

Status: review. Base: main `555ae4a` (PR #21). Branch: `web/t-w3.07`.

## Goal and scope

Add the optional gear checklist described in ADR 0011, system design §6.11, INV-19
and INV-28. A host prepares a checklist during creation or in management. Eligible
members see their own personal ticks and one claimant for each shared item.
Complete the gear part of the W3 exit on the existing real stack.

## Milestones

1. **Data model and API.** Add migration 0025 and a `gear` module that owns
   `gear_items`, `gear_checks` and `gear_claims`. Enforce fixed item kind, trimmed
   plain text of 1 to 60 characters, case-insensitive names and a stable order, with at most
   30 total and 20 shared items per activity.
   Use primary keys `(item_id, user_id)` for personal ticks and `(item_id)` for
   shared claims. The activity row lock serializes the checklist limit, gear writes
   and RSVP changes. Test concurrent additions at the shared-item limit. Use the documented GET/POST/PATCH/DELETE and tick/claim routes.
   Publish the actual status codes and ErrorEnvelope and regenerate the client.
   Add import-linter coverage and exercise up/down migration on PostgreSQL.

2. **Membership and lifecycle (INV-19).** Gate every read or write using the
   activity host or a confirmed RSVP or a live offer with `offer_expires_at > now()`.
   The host qualifies even when they take no seat. A waitlist place, expired offer,
   previous RSVP or invitation preview grants no gear access. Researcher/admin
   roles add no grant. Anonymous requests get 401, a known visible activity with
   insufficient rights gets 403, and hidden or missing activities get the same 404.
   Resolve item IDs inside their parent activity and compute private projection
   and access in the same database snapshot. Only the host can change the item
   definitions, and each eligible member controls their own ticks and claims.
   Use the approved time window in ADR 0019. Add tests immediately before and at start
   and end, for cancelled/ended activities and for live and worker-delayed expired offers.

3. **One claimant and release (INV-28).** While holding the activity lock, attempt a
   database insert with the unique item key. When two eligible members claim concurrently,
   exactly one succeeds and the other gets 409 `GEAR_ALREADY_CLAIMED`. An identical
   retry by the successful claimant returns that claim. The Web refetches and shows
   the actual claimant after a conflict. The claimant alone can release their
   live claim; repeated release is harmless.
   - Cancellation, voluntary exit, removal or expiry revokes access immediately.
     Reuse the existing `rsvp.updated` outbox consumer for idempotent physical
     cleanup of that member's personal checks and claims. The item stays and
     appears unclaimed. The read and claim paths treat a stale claim as available
     even when the worker has not run. On a new claim, retire any stale row in the
     same transaction before inserting the replacement.
   - Compare against the current RSVP episode using the existing `queued_at`
     boundary, which changes on a new booking and survives offer acceptance.
     Under the activity lock the consumer rechecks the live RSVP and only removes
     state from an episode that has ended. If a member rejoins, they start with
     empty gear state, and a late or duplicate event must preserve new checks or
     claims. A member becoming confirmed from a live offer keeps their current
     choices. Cover leave vs claim, reclaim while the worker is stopped, late
     cleanup after rejoin and a live offer becoming confirmed.
   - Apply the existing 30-day retention rule in the daily cleanup path, with
     the gear service deleting its own tables. Test that purge respects the cutoff.

4. **Web and verification.** Add the optional create section with draft and retry
   support, a host management section, and a member checklist on the activity
   page. Account-scoped queries use the generated client and clear on session
   change or loss of access. Use the existing UI primitives, localize en, zh-CN
   and ms, and check keyboard, light/dark and phone/tablet/desktop layouts. Assert
   that another member cannot see personal ticks and former members cannot
   retain the previous account's checklist. Extend the T-W3.06 real-stack exit
   with a host adding one personal and one shared item and a member ticking and
   claiming them. Run full backend and Web checks, migration and client
   verification, and the W3 real-stack journey. Record results in the PR.

## Approved decisions

- The host edits the draft or upcoming list. Items freeze at kickoff. Eligible members can
  use the list from publication until the event ends or is cancelled, then it is read-only.
- A rename keeps the claimant. The displayed label version is acknowledged for that claimant
  only, and an older acknowledgment never clears a later rename. Confirm deletion with the
  claimant's name. T-W4.03 owns the chat system message on rename.
- Initial items use the optional create payload and the existing account-scoped key in the
  activity transaction. Labels are unique across kinds, case-insensitive, and at most 60
  characters after trimming. An activity can hold 30 items, with at most 20 shared.
- The UI acknowledges an unread rename once its badge has been visible on the activity page.
  The read receipt does not change the checklist or the claim owner.

## Checklist

- [x] Record the approved rules and ADR 0019.
- [x] Test migration, membership, claim conflicts and release.
- [x] Verify the member and host Web flows and the local W3 real-stack exit.
- [ ] Owner review and merge after CI.
