# T-W3.04 Visibility and invitations

Status: in review. Base: main 907188f (PR #17).
Branch: web/t-w3.04.

## Goal and current behavior

Implement public, unlisted and invite-only publishing and host invitation management.
Close security review item 6 before either restricted visibility option is enabled.

Before this task, activity creation accepted public only. Browse, search and recommendation
candidates already selected public activities. Activity detail by UUID or slug and direct
RSVP creation lacked restricted visibility rules. The database already stored visibility.
The management page and REST writes use the same activity model. Preserve bearer auth and
the legacy public create and join request bodies.

## Approved authorization matrix

All detail and invite entry operations here require sign-in. T-W3.05 owns public preview and
Open Graph. For authenticated requests, a missing activity and an activity the requester
cannot see return the same 404 ACTIVITY_NOT_FOUND envelope. Apply this before reporting RSVP
eligibility, stale versions or invite-specific errors for hidden activities.

| Activity and requester | Detail by UUID and by slug | New direct RSVP | Invite validation |
| --- | --- | --- | --- |
| Public, published, signed-in visitor | Limited detail | Existing join rules; no invite | No grant or use |
| Unlisted, published, signed-in visitor with direct link | Same limited detail by either identifier | Existing join rules; no invite | No grant or use |
| Invite-only, published, visitor without valid token | 404 | 404 | 404 for a missing, invalid, mismatched, expired, revoked or exhausted token |
| Invite-only, published, visitor with valid matching token | Limited detail through authenticated invite validation | Token required; consume only when the RSVP is written | Limited detail; no seat, use or persistent grant |
| Invite-only, confirmed, live offered or waitlisted participant | Detail without presenting a token again | Existing duplicate/offer behavior; any new participant join requires a valid token | No consumption for validation |
| Invite-only, former participant on an ongoing activity | 404 without a current qualifying RSVP or valid new invite; deny a host-removed participant even with a token | Valid new invite required for an eligible former participant; no rejoin after host removal | Normal validation for eligible former participants |
| Draft, non-host | 404 | 404 | 404 |
| Cancelled or completed, current or former participant | Retain existing signed-in detail rules and INV-20 field redaction | Existing closed-state response | No new grant or use |
| Cancelled or completed, unrelated requester | 404 | 404 | 404 |
| Host | Own detail and management | Existing host behavior | Host can administer invites for an eligible activity |

Every authorized non-member gets a null address and Maps link and area-centroid coordinates.
Only the host, confirmed participants and live offers get exact venue access. Only the host
and confirmed participants get payment notes. An expired offer that the worker has not yet
cleared is not current access. A valid token is not a chat, roster, attendance or address grant.

Invite administration is host-only. Return 404 for hidden or mismatched activity/invite IDs
and 403 to an authenticated non-host who can already see the activity. Verify the same boundary
on related existing activity routes, including the versioned mutations, roster, attendance and
the old WebSocket handshake. Keep WebSocket access based on the live seat rule.

## Implementation and verification

1. **Centralize visibility before enabling it.** Resolve UUID and slug to the same policy
   and use the activity and RSVP services' existing composition boundary. Read visibility,
   requester scope and address authorization against a consistent database snapshot. Gate
   the RSVP write under the activity lock before eligibility or receipt handling can reveal
   a hidden activity. Reuse the scope on roster and management permission-denied paths.
   Preserve public-only discovery (including recommendation candidates and reuse) and
   the host's own list. Include the matching set of widened public activities in
   recommendation reuse inputs so even stored empty snapshots refresh after a widening.
2. **Invitation model and APIs.** Add append-only Alembic migration 0023 for
   activity_invites with activity, creator, unique SHA-256 token hash, expiration, optional
   max uses, counter and revocation. The schema describes rsvps.invite_id, which is not
   present in the base revision. Add it alongside a redemption ledger with a unique
   (invite_id, user_id) pair for system design section 10.2. Use cryptographically random
   URL-safe tokens. Add
   GET/POST /activities/{id}/invites and DELETE /activities/{id}/invites/{invite_id}, plus
   authenticated POST /activities/{reference}/invites/redeem returning limited detail
   from a token in the body. Only creation returns the original secret. Lists show metadata.
   Validate activity binding, status, expiry, revocation and remaining uses without returning
   invite-specific information to an unauthorized caller. Record the approved API in the
   ADR/system design and regenerate OpenAPI and the client.
3. **Redemption and RSVP transaction.** Preview does not consume a use or create a grant.
   A non-host invite-only join sends optional invite_token alongside the existing join body.
   Keep lock order activity row, RSVP user advisory key, then invite row. Check and consume
   the first use per invite and account atomically with the confirmed or waitlisted RSVP.
   An ineligible join, full waitlist or rollback consumes nothing. A repeat use by an
   eligible former participant with the same active invite does not increment the count.
   Expiry or revocation still blocks a new join. Use RSVP receipt semantics to recover
   the same response on a retry. A valid retry can recover a successful response
   for an already-authorized booking even if the last use was just taken. A replay must not
   bypass loss of activity access. Never store the raw token on a receipt, in logs, research
   data or outbox payloads.
4. **Web.** Add the signed-in invite entry, sign-in continuation, and host create/list/revoke
   and copy-link flow. Strip the secret from the address bar on capture. Keep any temporary
   token scoped to the activity and browser tab, remove it on account switch or completion,
   and use a clean next URL without the secret. Use localized text in English, Simplified
   Chinese and Malay. Add the visibility control to create and host editing,
   limiting the published control to widening. Keep public previews and unauthenticated OG in T-W3.05.
5. **Tests.** Cover all matrix cells with real PostgreSQL API tests, comparing unauthorized
   responses across UUID, slug, RSVP and redemption. Verify expired, revoked, exhausted,
   wrong-activity and missing tokens, privacy fields, owner-only list/revoke and hidden
   results absent from feeds. Use two connections for last-use joins, idempotent retries,
   revoke versus join, and a failed join that must roll back the counter. Test the migration
   from empty and existing databases. Add Web E2E for sign-in continuation, the generic
   unavailable state, a successful invite join, host management and token removal from URLs.
   Run normal checks, regenerate the client, measure initial JS and take review screenshots.

## Owner decisions

1. Drafts may use any visibility. Published activities may widen to unlisted or public.
   The server rejects narrowing with 409 and the next browse/recommendation request
   includes newly public activities when they match the filters.
2. Preview does not spend a use. The first successful confirmed or waitlisted join per
   invite and account spends one use. Hosts manage invites and may set a use limit or
   shorten expiry. The default is the earlier of seven days and the start.
3. Current waitlist access is limited. An expired offer loses live access immediately.
   Previous participants keep the cancelled/completed read rules. Show specific
   invite errors only to viewers who already have access.
4. Use fragment links. Keep a pending token in the originating tab's session storage
   across sign-in/registration for at most one hour. Clear on successful preview
   or logout. A successful preview keeps the token in memory for the RSVP only.

## Next PR description note

T-W3.01 create E2E passed 12/12 in both UTC and America/New_York browser projects. The
publish flow submitted 12:00Z and 14:00Z for the 20:00 and 22:00 Kuala Lumpur inputs.

## Handoff

- [x] Review the policy, link format and additive API with the owner.
- [x] Implement and test the authorization matrix before enabling restricted visibility.
- [x] Verify the empty database and previous revision upgrades, downgrade, and the
  PostgreSQL last-use, retry and revocation races.
- [x] Run backend and Web checks, regenerate OpenAPI and the shared client, and
  update PLAN.md. The initial JavaScript is 226.71 kB gzip (250 kB budget).
- [x] Capture the visibility, invite management, sign-in continuation, preview and
  error states at 375, 768 and 1440 CSS pixels in light and dark.
- [ ] Owner reviews and merges the PR after both CI jobs pass.
