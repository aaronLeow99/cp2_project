# T-W3.01 Create activity

**Approved, 2026-12-16.** Base: main `8db0944` (PR #12). The plan follows
T-W3.01 in the web roadmap, D-12, ADRs 0013 and 0015, system design §§6.2, 7.1–7.2 and 15,
and web architecture §§4, 8 and 10. Owner decisions are recorded below.

## Goal

A verified account creates and publishes an activity in one web flow. Hosts are authorised
by activity ownership. The form uses a seeded area, venue name and address. The host can
reserve a place at publish time. Public discovery and the frozen Android contract keep
working with the additive API.

## Starting point

- Activity ownership already lives on `organiser_id`. Create, mutations, roster and check-in
  access, draft reads, `mine=true` and realtime still use the legacy account role in some paths.
  WebSocket subscriptions recheck ownership or seat access. The client and event payloads
  already exist. Create already requires verified email and separate create and publish calls.
- The existing unique venue key is `(area_id, lower(name))`. The Android inline write already
  reuses a duplicate and derives an area from its point. The standalone venue API is new.
  A venue with no point already has a numeric area-centroid fallback in activity detail.
- Discovery and recommendation candidates filter published activities. Visibility is absent
  from the model. Recommendation snapshots can reuse the stored item list for ten minutes.
- The shared schemas package, area picker, dialog and sheet primitives, session cache,
  activity queries, and timezone and fee formatters are available. The shell's Create control
  is disabled. Chat, sharing, invite validation and gear have their own scheduled tasks.

## Milestones

1. **Host permissions.** Start with a small D-12 commit. Change the ownership checks in
   activities and realtime and exercise the check-in and roster callers. Keep email
   verification on create, the meaning of check-in `source="organiser"`, and the bearer
   and cookie entry points. Test a new verified participant as host, unrelated users with
   and without the old role, private drafts, ownership filtering and WebSocket rechecks.
2. **Venue and visibility contract.** Append the next migration for `visibility`,
   `payment_note` and `rsvps.is_organiser`. Existing activities default to public. A booking is a
   host seat (`is_organiser = true`) exactly when the booker is the activity's current host:
   the migration backfills existing RSVPs by this rule, and a host who books their own
   activity through the ordinary join (Android) gets a host seat. Scope the venue uniqueness key to creator and area.
   Implement `GET /venues?area_id=` and `POST /venues` under the approved address policy.
   Validate an actual seeded area. Use the creator-scoped DB index for both inline and standalone creation. Apply public-only filtering to general listing, recommendation candidates
   and cached recommendation delivery. Keep the owner's `mine=true` listing. Expose payment
   notes only to the host and confirmed participants. Update the `RegionView` description.
3. **Publish transaction.** Apply the host's seat choice with the activity row locked before
   the host's user advisory lock. A confirmed host RSVP uses the existing transaction,
   version, history, seat-count and scheduling paths. Preserve the overlap constraint and
   test that a conflict leaves the draft unpublished. Prevent a second publish from creating
   another seat or side effect. Test the opt-out, overlapping concurrent publishes or joins,
   ordinary cancellation of the host RSVP, and activity cancellation. Keep experiment
   assignment for the experiment module in W8. Regenerate the OpenAPI snapshot and client.
4. **Create web flow.** Load `/create` lazily with the signed-in shell. Use the Refined Mono
   numbered sections (idea, time and place, spots and fee), a desktop live preview, a phone
   sheet and a review before publishing. Add shared Zod validation, three locale files,
   and the existing time, fee and area helpers. Include the specified player, schedule,
   waitlist and price limits. Keep one draft per account on the device. Save the returned
   draft ID and version before publishing so failure can retry the existing draft. Confirm
   an ambiguous publish response by reading the draft before trying again. Avoid a blind
   second create if the first response is lost. Map email, venue, stale-version and overlap
   errors to the relevant controls. Clear the local draft on success.
5. **Verification and delivery.** Run an empty and seeded DB upgrade, focused integration
   and concurrency checks, backend lint/types/import checks, generated-client regeneration,
   Web unit tests, Playwright, and production build and bundle checks. Cover verified and
   unverified entry, duplicate venues, paid creation, host seat on/off, reload and publish
   recovery. Check keyboard, axe and screenshots at 375, 768 and 1440 px in light and dark.
   Keep screenshots outside Git. Update PLAN.md and the relevant acceptance text only after
   approval and verification. Include the existing standalone PLAN.md follow-up commit in
   the same PR, and let the owner merge after CI.

## Owner decisions

1. Scope venue names to creator and area; never compare addresses. Backfill from the first activity host. Suggestions and explicit ID writes require address access through creation, hosting or confirmed/offered participation. Hidden and missing venue IDs return 404.
2. Hidden or missing activity: 404. Visible activity, host-only operation by another user: 403.
3. Publish public activities only. Defer other visibility choices to T-W3.04.
4. Web explicitly sends the host seat choice, initially checked. Omitted on Android means no seat. Host seats count toward capacity; ordinary withdrawal is forbidden. Exclude the host from attendance verification, badges and RQ2 training and evaluation.
5. Use the existing bottom navigation Create control on mobile; open activity detail after publish.

## Decision log

- 2026-12-16: Owner approved implementation and creator-scoped venues across both clients.
- 2026-12-17: Owner rule for host seats: a booking is a host seat exactly when the booker is
  the activity's current host, for the 0019 backfill and for the ordinary join alike (INV-26,
  RQ2). There are no real users yet, so the backfill changes no one's behaviour. A change of
  host must recompute `is_organiser` for the old and new host (recorded on T-W3.03).
