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
3. **Their places are given up.** Each of their RSVPs that is confirmed, offered or waitlisted is
   left through the existing leave logic, one activity at a time in the L1 lock order, so waiting
   people are promoted by the existing rules. The account is marked as being deleted and committed
   first, so new joins, accepts and creates are refused while it runs, and a retry continues where
   a failed run stopped.
4. **Every entry point refuses at once (INV-30).** All refresh tokens are revoked; an access token
   of the account is refused on its next use, not when it expires; open `/ws/me` sockets are closed
   and no new ticket is issued; push tokens are deleted. Chat REST, the host's actions and every
   other endpoint refuse it. T-W8.05's deactivation and T-W7.02's session revocation use the same
   mechanism.
5. **Deleted at once:** email, password hash, display name, username, bio, avatar and banner (the
   rows and the files, including any pending cleanup, ADR 0023), the profile location and the
   browse region (ADR 0027), interests, pins, settings including the notification switches,
   push tokens, email tokens, refresh tokens, unread and mute state, poll votes, private gear
   lists, idempotency receipts, notifications and reminders, and queued emails and pushes that
   are not sent yet (the worker also checks the account before sending). The addresses of venues
   the person entered are deleted. Recommendation requests, candidates and impressions are deleted
   and research consent is withdrawn, as ADR 0014 does on withdrawal.
6. **Kept, shown as "Deleted user":** chat messages (they still expire with the chat, ADR 0020),
   past activities they hosted or joined, RSVP history and attendance records. The account row
   stays as a tombstone with no personal data, because these records refer to its id. The id still
   links the kept records to each other: this is pseudonymisation, not anonymisation. Whether and
   how kept records are used for research is decided by the project lead in the T-W8.02 plan (D-31);
   the privacy and ethics requirements for that use stay.
7. **Names and email.** The old username and every name in `username_history` are reserved and
   never given to anyone else, and they no longer lead to the person. The same email address can
   register again and gets a new, unrelated account.
8. **Backups.** A deleted account can remain in a database dump until that dump is deleted. On the
   development machine the owner deletes old `backups/*.dump` files by hand; on the deployment the
   only dump is the one taken before a migration, deleted once the migration check passes
   (`deploy-azure.md` section 9).

## Consequences

- New invariant INV-30, with `test_inv30_*` tests when it is built (HTTP, realtime and push, with
  credentials issued before the deletion).
- The account row needs a nullable email and username, or equivalent, so a tombstone keeps no
  personal data and the email can register again; the migration is planned with the work.
- Deleting an account is a large change: the revocation mechanism (shared with T-W8.05), the
  deletion itself, and the page. Each is its own PR, apart from any look changes.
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
