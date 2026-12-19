# T-W5.03 User-selected reminders

Status: backend and web in review. Base: main after PR #36. Branches: `web/t-w5.03-backend` and `web/t-w5.03-web`.
References: web roadmap T-W5.03, system design §§5.4, 6.4, 10.2, 12.7, 14.3 and ADR 0022.

## Approved scope

- First commit: on the activity page for an open offer, suppress that offer in the popup for
  plain activity links and `?offer=1` links alike. Keep other offers available in the popup.
  W3 and W4 journeys accept straight from the activity bar.
- Each confirmed booking starts with the account defaults in `user_settings.extra_reminder_offsets`.
  Choices are 30, 60 and 180 minutes. Save the defaults in Settings > Notifications for
  future bookings. Edit a booking's choices on its activity page; an empty list clears them.
- Use a distinct `user_reminder` task and notification kind, delivered the same way for every
  account. It does not use study assignments or consume the intervention's reminder allowance.
  The rules table selects in-app and optional email. Standard reminders retain their critical rule.
- The center's Reminders tab shows standard and user-selected reminders, paginated by the server.

## Milestones

1. **Offer regression.** Share the account-scoped activity query to match a slug to the offered
   activity ID. Verify delayed lookups, other pages and multiple offers. Remove the dialog-dismiss
   steps and run the W3 and W4 journeys.
2. **Storage and scheduling.** Migration 0031 defines the RSVP-owned selection table and
   records the offset for delivery rechecks. Read and write defaults through Users. Seed each
   new confirmed booking from defaults, return its selections with the existing personal RSVP
   read, and replace them atomically through the owner-only `PUT /rsvps/{id}/reminders`.
   Serialize against activity edits and RSVP changes through the existing activity lock.
   Schedule only future due times with `rsvp_id:user_reminder:offset:schedule_version`.
   Move existing selections to the new version on rescheduling, including when the venue
   changes. Cancel pending work on departure or deselection. Check membership, versions,
   timing and current selections both at dispatch and before an email send.
3. **Delivery and filter.** Extend the existing notification rule, templates, dispatch and
   cursor-paginated inbox. Use the existing email preference at send time. Test stale work,
   opt-out, idempotent retries, activity authorization and inbox boundaries. Regenerate
   the OpenAPI snapshot and shared client.
4. **Web.** Add the per-booking controls and the account defaults in Notifications settings.
   Add an addressable Reminders tab and localized labels for the new kind. Add the Malay
   strings to the review list. Use account-scoped reads and writes and show save failures.
   Verify 390 and 1440 px, keyboard and axe, in English, Simplified Chinese and Malay. Capture
   the reminder controls and filter outside the repository.

## Checks

- [x] Popup regression and W3/W4 real-stack journeys (W5 also passed).
- [x] PostgreSQL upgrade from empty, downgrade, API, scheduling and delivery scenarios (579 backend tests).
- [ ] Web tests, axe, type checks, lint, encoding, client regeneration and bundle budget.
- [ ] Both branches pushed, PRs open and CI green.
