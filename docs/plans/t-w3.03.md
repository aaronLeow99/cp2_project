# T-W3.03 Host manage

Status: in review. Base: main e7523b9 (PR #16).
Branch: web/t-w3.03.

## Goal and current behavior

Provide a "My hosted activities" list and a signed-in, host-only /a/:slug/manage route for
editing, cancellation, the RSVP roster, participant removal and attendance verification.
Reuse the existing activity, venue, roster and attendance APIs. The archived organiser
editor and attendance view at 618f4d5^ are behavior references. Use the current Web
components, Refined Mono conventions, and account-scoped query keys.

- Activity detail, browse and recommendation views read activity and venue data before
  separate RSVP access reads. PostgreSQL READ COMMITTED allows those statements to see
  different commits. The recommendation transaction also stores consented research data.
- Activity updates already bump schedule_version on a time or venue change. Check-in
  reschedules label finalisation only when the time range changes. The worker checks its
  due time, but does not check the schedule version in the claim key.
- Activity cancellation currently takes a version and stores cancelled_at. RSVP
  withdrawal already records the machine reason activity_cancelled. The activity has no
  host-written cancellation reason.
- The host-only attendance repository already filters is_organiser. Attendance edits
  already take activity_version and label_version. An organiser removal endpoint and
  RSVP_BLOCKED_BY_ORGANISER are still needed.

## Milestone 1: resolve address access before enabling venue changes

- Compose the existing RSVP-owned venue_member_activities subquery into the activity and
  venue projection. In one SELECT, read the current venue, check ownership or current
  membership, and redact its address and exact coordinates for everyone else. A confirmed
  RSVP or an offer with offer_expires_at > now() grants access. A waitlist place, expired
  offer or historical RSVP does not. Derive maps_url only from an authorised address.
  Project payment_note for the host or confirmed participants using that same snapshot.
- Use the same projection for detail by UUID or slug, list and recommendation response
  views, including reused recommendations. The returned venue id and area-centroid
  behavior stay the same. Use fresh scalar values for the venue projection so objects
  already loaded in a SQLAlchemy session cannot supply an earlier venue. Keep seat counts,
  display names and other follow-up reads outside the address authorisation decision.
  Keep the existing data-owner boundary through ActivityRsvpHooks. Avoid read locks or a
  change in isolation for the entire recommendation transaction.
- Keep the existing authorised venue suggestions and explicit venue-id write checks.
  Reuse POST /venues then versioned PATCH /activities/{id} for a new venue. Enable venue
  edits only after both the snapshot and finalisation checks below pass.
- Validation: use two independent PostgreSQL connections and explicit transaction
  barriers. Pause the reader after its projection while the writer commits a venue
  change and seat grant. Assert that a pre-change read yields the old area-only view and a
  post-change read yields the new exact view. Reverse the access transition and check
  that post-revocation responses return only the new area's centroid. Test an expired
  offer still marked offered by the worker. Cover address, coordinates and Maps in the
  response, including browse and recommendation projections, without changing RQ1 inputs.

## Milestone 2: align label finalisation and race-test host writes

- When a published activity's schedule_version changes, cancel unfinished
  label_finalise work for the old schedule and schedule exactly one replacement at
  ends_at + 24 hours, keyed activity_id:label_finalise:v{schedule_version}. Venue-only
  changes replace the key even when due_at is identical. Title-only changes and other
  edits without a schedule change reuse existing finalisation work.
- Parse and validate the schedule version from the worker claim key. Under the activity
  row lock, compare the claimed version, current activity status and deadline, and check
  the clock. A stale or cancelled claim returns without writing labels or completing the
  activity. A current claim fills only pending participant labels with unknown. Keep
  the current prohibition on time edits after labels exist. Venue-only updates do not
  erase existing labels. Keep activity.version for edit conflicts and label_version for
  attendance corrections.
- Preserve L1 from ADR 0015. Take one activity row lock before any RSVP advisory locks,
  then acquire user keys in sorted order wherever a write can promote a waitlisted
  participant or change occupied time. Verify attendance and cancellation against current
  state under that same activity lock. Attendance reads remain ordinary reads.
- Validation: run separate-connection races for capacity and time edits versus join,
  venue-only edit versus an already claimed old task with the same due_at, and two
  finalisers. Race verification, cancellation and finalisation in both lock orders with
  controlled clocks. If verification wins before the deadline, later finalisation keeps
  the recorded label. If cancellation wins, later verification/finalisation adds no
  labels. If prior verification exists, cancellation appends not_applicable and preserves
  its history. If finalisation wins, completed activity rejects further cancellation and
  verification. Verify each label history, cache value and final activity state.

## Milestone 3: host API and Web workflow

- Open a lazy-loaded manage route from the host's activity detail. Use the existing
  paginated GET /activities?mine=true for the proposed /hosted list.
- Reuse the existing version check for edits and cancellation. On stale state, show the
  conflict, refetch the latest data and preserve the user's unsaved input until they
  decide to apply or discard it. Reuse the server's 404/403 visibility rules. Keep
  mutation errors visible and use the API response before showing success. Add the Web
  copy in en, zh-CN and ms.
- Propose a nullable activities.cancellation_reason in a new 0022 migration and an
  optional reason in the existing cancel API. Write the reason inside the cancellation
  transaction. The Web asks for trimmed, plain text up to 300 characters. An older
  client may send only version, and old records with no reason use the existing fallback.
  Project the reason for every viewer authorised to see the signed-in cancelled detail.
  Leave historically eligible users' cancelled-detail read permissions intact. Keep the
  text out of logs, research data, public or share responses, WebSocket payloads and
  notification payloads.
  Document the approved storage and access rule in an ADR before changing system design.
- Propose POST /activities/{activity_id}/rsvps/{rsvp_id}/remove with the RSVP version.
  Reuse the RSVP state machine and promotion under the activity lock. Reject removal of
  the host's seat and block self-rejoin with RSVP_BLOCKED_BY_ORGANISER after a host
  removal. Reuse plain roster reads and existing pagination.
- Reuse the host-only attendance APIs. Show the deadline and enable verification only
  from the end up to but excluding end + 24 h. Keep checked-in rows locked as present.
  Support present, absent, mark remaining present and reasoned corrections. Exclude the
  organiser in the data query, across pages and in bulk verification, direct writes and
  finalisation. A host seat still counts toward capacity. Leave host transfer to its
  future task and keep the existing HOST_CANNOT_LEAVE rule.
- Record verification reminders as a T-W5.01 follow-up because they need the in-app
  channel. ADR 0011 also describes attendance.verified, which has no producer today.
  Confirm whether the producer ships with this task or with the badge follow-up.

## Approved decisions

- Store the optional reason and after-start marker in migration 0022 and in the cancellation
  transaction. Web requires 1 to 300 characters. All viewers who can open the signed-in
  cancelled detail can see the reason. Share, OG and iCalendar omit it (D-08).
- After the start and before the verification deadline, only cancel if the activity did not
  take place. Require a reason and explicit confirmation. Any check-in or host verification
  blocks that action with 409. Keep coverage for audit-history preservation if an internal
  cancellation encounters prior labels.
- A published activity keeps its category and currency. The fee cannot increase after a
  non-host participant confirms. Host removal is pre-start only, with removed_by_host
  separately recorded and excluded from participant cancellation features and RQ2 labels.
- Use /hosted and the server-provided manage action. T-W6.04 will decide on a History tab.
- Implement the attendance.verified producer and consumer together in T-W6.06. Backfill
  existing host-verified attendance when that task ships. Defer reminders to T-W5.01.

## Checks and handoff

- [x] Owner approves API, schema, visibility, lifecycle, navigation and event timing.
- [x] Milestones 1 and 2 pass before venue edit can be reached from Web.
- [x] PostgreSQL and API tests cover roles, removed participants, old cancellation bodies,
  cancelled detail privacy, no host in attendance, the full ended-activity verification
  flow, and migration 0022 upgrade from an empty database and downgrade.
- [ ] Check the generated client, Ruff, mypy, import boundaries, Web lint, type checks,
  Vitest, Playwright, axe and initial JS budget. Capture normal, stale or error, and
  attendance views at 375, 768 and 1440 px in light and dark outside Git.
- [ ] Update PLAN.md, push the branch, open a PR to main and wait for foundation and web.
  The owner merges.

## Deferred integration checks

- T-W3.05 and T-W5.04 will test the public share, Open Graph and iCalendar renderers.
  The signed-in-detail visibility, non-detail projection and outbox omission are
  exercised here against PostgreSQL.
- T-W8.02 will build the research extract. The database stores cancelled_after_start
  and separately classifies removed_by_host for that extract.

## Decision log

- PR #16 merged. The owner approved T-W3.03 and the decisions above.
- The roadmap already requires the address snapshot and finalisation fixes before venue
  management, as well as host-seat exclusion from attendance.
