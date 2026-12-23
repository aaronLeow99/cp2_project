# ADR 0028: Deleting an account

- Status: Accepted 2026-12-24 (owner, D-38). **Approved, not built.** Replaces the "delete with
  30-day grace" in T-W7.02 (`web-roadmap.md`).
- Changes: `system_design.md` 3.22 -> 3.23 (INV-30, §6.1, §15.4; applied in place), `PLAN.md`,
  `web-roadmap.md`, `docs/design/ui-spec.md`, `docs/design/refs/LAYOUT.md`.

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
   the person entered are deleted. Recommendation requests, candidates and impressions are deleted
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
   past activities they hosted or joined, RSVP history and attendance records. The account row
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
   (`deploy-azure.md` section 9).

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
- Logs and backups are covered by their retention, not by the deletion (`deploy-azure.md`).

## Alternatives considered

- **A 30-day grace period (T-W7.02 as planned).** Keeps personal data longer and needs a restore
  path; declined by the owner.
- **Delete every record of the person.** Would remove other people's chat context, activity
  history and attendance records.
- **Cancel open hosted activities automatically.** Cancelling affects every member; the host
  decides that themselves.
- **Offer a data download.** Not now (owner, 2026-12-24).
