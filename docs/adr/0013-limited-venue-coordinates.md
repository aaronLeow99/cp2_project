# ADR 0013: Limited venue coordinates

- Status: Accepted 2026-12-11 (owner chose option (a) of the T-W2.01 INV-20 question).
  Implemented in `086e999`.
- Changes: `system_design.md` 3.2 -> 3.3 (INV-20 rewritten in place), `web-roadmap.md`
  (T-W2.01 acceptance). Supersedes the owner's earlier T-W2.01 answer that non-members get
  `null` venue coordinates.

## Context

INV-20 limits what a viewer who has not joined an activity may see. For T-W2.01 the owner first
decided that activity list and detail responses return a `null` venue address **and `null`
latitude and longitude** to non-members, waitlisted users included.

The frozen Android app builds Google Maps and Waze links from `venue.latitude` and
`venue.longitude` (`frontend/mobile/src/app/activities/[id].tsx:56`, `venueDirections`).
Nullable coordinates break `pnpm --filter mobile typecheck` and would give the app links with
"null" in them at run time. `frontend/mobile/` may not be edited (D-07).

Three options were put to the owner:

- (a) Address `null`; coordinates replaced by the venue area's centroid for non-members.
- (b) Coordinates `null` as first decided, and unfreeze the app to change one line.
- (c) Hide only the address and keep returning the exact coordinates.

## Decision

Option (a). For activity list and detail responses (and every response built from them, such as
For You cards):

1. The host and participants with a confirmed or offered seat get the venue address and the
   venue point.
2. Everyone else, waitlisted and cancelled users included, gets `address = null` and the
   centroid of the venue's area as `latitude` and `longitude`.
3. A venue without a point uses its area centroid for every viewer.
4. Latitude and longitude stay numeric in the OpenAPI contract; only `address` is nullable.

This replaces the earlier "non-member coordinates are `null`" decision.

## Consequences

- The exact venue point is never exposed before joining; the area centroid is already public
  through `GET /regions`.
- The Android app keeps compiling and building links. For a non-member it shows no address and
  its directions point to the area centre, not the venue. Tracked in PLAN.md Known issues until
  the Android rebuild (A1).
- Share previews (T-W3.05) follow the same INV-20 rule.
- Tests cover the host and confirmed, offered, waitlisted, cancelled and unaffiliated viewers.

## Alternatives considered

- **(b) Null coordinates and unfreeze Android.** Breaks the frozen app's typecheck and would
  break the freeze (D-07) for one line, and the old app would still build broken links.
- **(c) Hide only the address.** Does not satisfy INV-20: the exact coordinates reveal the
  venue as precisely as the address.
