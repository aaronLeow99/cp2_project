# ADR 0028: Deleting an account

- Status: Accepted 2026-12-24 (owner, D-38), with the addendum of 2026-12-25. Built across
  backend (INV-30 #86/#100, deletion #115 migration 0042), web (#121), and Android (#128).
  Replaces the "delete with 30-day grace" in T-W7.02 (`web-roadmap.md`). Note (D-45, owner
  2026-12-26): T-W7.02 session revocation UI and T-W8.08 research consent/exports will not be
  built; INV-30 and account deletion cleanup stay.
- Changes: `system_design.md` 3.22 -> 3.23 (INV-30, §6.1, §15.4; applied in place), `PLAN.md`,
  `web-roadmap.md`, `docs/design/ui-spec.md`, `docs/design/refs/LAYOUT.md`. With the backend:
  `system_design.md` 3.23 -> 3.24.

## Context

There is no way to delete an account. T-W7.02 planned deletion with a 30-day grace period and
asked for immediate revocation of access for disabled or deleted accounts; T-W8.05's server CLI
deactivates accounts and needs the same immediate refusal. Access tokens are stateless JWTs valid
for 15 minutes, so today a revoked session keeps working until its token expires. Many tables,
files and queues hold a person's data, and past activities, chat messages and attendance records
of other people refer to the account's id.

## Decision

1. **The person deletes their own account** in Settings › Account › Delete account, confirming
   with their password. There is no grace period and no recovery. There is no data download.
2. **Open hosting first.** While the person hosts an activity that has not ended, deletion is
   refused (`409`, with the list); the page links each one to its cancel or manage page. They cancel
   it or wait until it ends.
3. **Places in activities that have not started are given up; the rest is history.**
   - Not started: each RSVP that is confirmed, offered or waitlisted is left, and a freed seat goes
     to the waitlist by the existing rules.
   - Started or ended: the RSVP, the host's own seat and the attendance record are history. They
     are kept and their status does not change.
   - Whether an activity has started is read from the server clock under that activity's lock.
   - The request marks the account as deleted and records the cleanup in the same transaction (the
     outbox, INV-06), so new joins, accepts and creates are refused from then on. The cleanup is an
     internal server job, not a call as the person: the person's own leave endpoint refuses an
     account that is no longer active. The job uses the same leave and promotion logic, one
     activity at a time in the L1 lock order.
   - If the job fails part way, the server continues it by itself. Every step can run again with the
     same result: a place already left, a vote already deleted or a file already removed is skipped.
4. **Every entry point refuses at once (INV-30).** All refresh tokens are revoked; an access token
   of the account is refused on its next use, not when it expires; open `/ws/me` sockets are closed
   and no new ticket is issued; push tokens are deleted. Chat REST, the host's actions and every
   other endpoint refuse it. T-W8.05's deactivation and T-W7.02's session revocation use the same
   mechanism. It is built and tested before the deletion, as the first PR of this work (D-40
   step 4); before the deployment it is only rechecked.
5. **Deleted at once:** email, password hash, display name, username, bio, avatar and banner (the
   rows and the files, including any pending cleanup, ADR 0023), the profile location and the
   browse region (ADR 0027), the home area and home point, interests, pins, settings including the
   notification switches, push tokens, email tokens, refresh tokens, unread and mute state, private
   gear lists, idempotency receipts, notifications and reminders, and queued emails and pushes that
   are not sent yet (the worker also checks the account before sending). The addresses of venues
   the person entered are deleted (when: addendum, item 1). Recommendation requests, candidates and impressions are deleted
   and research consent is withdrawn, as ADR 0014 does on withdrawal.
6. **Poll votes.** The account row stays (decision 7), so the foreign key's cascade never removes a
   vote; the job handles votes itself.
   - A poll that has not ended: the person's vote is deleted and the counts are updated and
     announced as when a member leaves. This includes polls of an activity that has started, where
     the RSVP is kept.
   - A poll that has ended: the vote is kept under "Deleted user" like the old messages, so the
     result does not change (INV-27). It goes when the chat is purged (ADR 0020). As for everyone,
     nobody sees who voted for what.
7. **Kept, shown as "Deleted user":** chat messages (they still expire with the chat, ADR 0020),
   past activities they hosted or joined (without the payment note and the meeting point: addendum,
   item 2), RSVP history and attendance records. The account row
   stays as a tombstone with no personal data, because these records refer to its id. The id still
   links the kept records to each other: this is pseudonymisation, not anonymisation. Whether and
   how kept records are used for research is decided by the project lead in the T-W8.02 plan (D-31);
   the privacy and ethics requirements for that use stay.
8. **Names and email.** The username and every name in `username_history` stay reserved for good and
   are never given to anyone else. Links with any of these names stop redirecting at once, also
   inside the 90 days a changed name normally redirects (D-39). The same email address can
   register again and gets a new, unrelated account.
9. **Backups.** A deleted account can remain in a database dump until that dump is deleted. On the
   development machine the owner deletes old `backups/*.dump` files by hand; on the deployment the
   only dump is the one taken before a migration, deleted once the migration check passes
   (`infra/deploy/azure.md` section 9).

## Consequences

- New invariant INV-30, with `test_inv30_*` tests when it is built (HTTP, realtime and push, with
  credentials issued before the deletion).
- The account row needs a nullable email and username, or equivalent, so a tombstone keeps no
  personal data and the email can register again; the migration is planned with the work.
- Deleting an account is a large change, in this order: the immediate refusal (INV-30, shared with
  T-W8.05 and T-W7.02), the deletion itself, and the page. Each is its own PR, apart from any look
  changes.
- The leave and promotion logic needs an internal entry next to the person's endpoint. Tests cover a
  job stopped after each step and run again, an activity that starts while the job runs, and votes
  in open and ended polls.
- A host who deletes their account after their activities ended leaves those activities in place
  with "Deleted user" as the host.
- Logs and backups are covered by their retention, not by the deletion (`infra/deploy/azure.md`).

## Alternatives considered

- **A 30-day grace period (T-W7.02 as planned).** Keeps personal data longer and needs a restore
  path; declined by the owner.
- **Delete every record of the person.** Would remove other people's chat context, activity
  history and attendance records.
- **Cancel open hosted activities automatically.** Cancelling affects every member; the host
  decides that themselves.
- **Offer a data download.** Not now (owner, 2026-12-24).

## Addendum (owner, 2026-12-25): decided with the backend

1. **Venue addresses.** Another host can use a venue the person entered. While an activity that has
   not ended uses it, its members need the address to find the place, so that address waits and the
   daily cleanup clears it after the last such activity has ended or was cancelled. Every other
   address of the person is cleared at once. No venue of the person can be chosen any more.
   - Cleared means `venues.address` and `venues.location` are NULL. Migration 0042 allows a missing
     address only on a venue that is out of use (`superseded_at` is set). The name and the area
     stay.
   - A past activity whose address was cleared answers to its members what INV-20 gives a visitor:
     `address`, `maps_url` and `meeting_point` null, the area's centre as the coordinates and
     `location_precision` `area`.
   - Such an activity cannot be published or moved to another time until its host picks another
     venue (`422`).
2. **Past activities.** The payment note and the meeting point are deleted with the account: they can
   hold a bank account, a phone number or a home. The title and the description stay. Drafts are
   deleted, because nobody else has seen them. The create key and its fingerprint are deleted with
   the other idempotency receipts.
3. **When the cleanup is finished.** `users.cleanup_finished_at` is set when nothing is left to
   delete. Addresses that wait (item 1) do not count, otherwise the check would repeat the whole
   cleanup until those activities end. A request that was let in just before the deletion can still
   write something, so only a run that starts at least ten minutes after the deletion finishes it.
   Every ten minutes the server queues each unfinished cleanup again; this also continues one whose
   attempts ran out.
4. **Locks (L1).** Creating, publishing, joining and accepting hold the account row with
   `FOR KEY SHARE`, after the activity. The deletion takes `FOR UPDATE` on the account and locks no
   activity. So either the write commits first and the deletion sees it, or it waits and is refused.
   `FOR UPDATE` in those writes would deadlock with a host who has locked the activity and writes a
   notification to the same person.
5. **Places in between.** Until the cleanup has run, a deleted account can still be on a waitlist.
   Promotion skips every account that is not active.
6. **How others see it.** The API sends the name `Deleted user` with a flag (`organiser_deleted` on an
   activity, `is_deleted` in the roster and the attendance list) so that clients show their own
   translation. Chat keeps `sender_name` null, as for any sender without a name.
7. **Share clicks.** The clicks on links the person shared are added to the count without a sharer for
   the same link and day, and the rows with the person's id are deleted: the number stays, the id
   does not.
8. **Teams and ratings (ADR 0030).** The ratings are
   deleted. Confirmed teams of activities that have started or ended are history like the attendance:
   they stay and show "Deleted user". In activities that have not started the person leaves, and so
   leaves the team. A result applied after the deletion writes no rating for the account.

9. **A started activity that moves** (owner, 2026-12-30). Decision 3 keeps the places in a started
   activity as history. When its host moves it to a new time, so that it has not started again, the
   places of deleted and deactivated accounts are no longer history and no cleanup would come back
   for them. The time change gives them up in its own transaction, by the same leave and promotion
   rules. It holds the account of every active place with `FOR KEY SHARE` in id order, after the
   activity and the RSVP user locks, so a deletion or deactivation running at the same time is
   either seen by the move or runs after it. A started activity that is not moved does not change.
