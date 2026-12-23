# ADR 0027: Browse region and For You from interests

- Status: Accepted 2026-12-24 (owner, D-37). **Approved, not built.** Supersedes in part ADR 0014
  (the home area in the candidate rule and in the request context, and decision 4's open question
  on randomised exposure).
- Changes: `system_design.md` 3.22 -> 3.23 (applied in place), `PLAN.md`, `web-roadmap.md`,
  `web_architecture.md`, `docs/plans/a1.md`, `docs/design/ui-spec.md`, `docs/design/refs/LAYOUT.md`.

## Context

Today sign-up asks for a state and an area (`users.home_area_id`). For You and the Home sections
use that home area, Explore has its own area picker in the URL, and Settings › Account changes the
home area. For You draws its candidates from the pinned Explore categories inside the home area
(ADR 0014, D-19). People browse for activities in places other than where they live, the pins are
a way to arrange Explore, not a statement of interest, and asking for a region before someone has
seen anything adds a step to sign-up. The region data covers only Kuala Lumpur and Selangor.

## Decision

1. **Browse region.** Sign-up and onboarding no longer ask for a region. A signed-in user picks a
   browse region from the top right of the page: all of Malaysia, one state or federal territory,
   or one district. The default is all of Malaysia. It is stored on the server with the user's
   settings (an additive field on `GET` and `PATCH /users/me/settings`), so it is the same on every
   device. Home and Explore share it; Explore has no region control of its own and names the region
   in one line of text. Only its owner sees it: it is not on the profile, in any other person's
   response, in a share preview or in a notification.
2. **Profile location is separate.** Edit profile gets a new optional location, stored as one
   region id at district level at most, never coordinates (INV-16). It is shown on the profile.
   Neither it nor the browse region is copied from `home_area_id`, which was never public. What
   happens to `home_area_id` is decided in the region PR's plan.
3. **Region data.** All 13 states and 3 federal territories with their districts are added as new
   seed data in a new migration; the frozen `0010_regions.sql` is not changed. The source and its
   licence are chosen and checked in the region PR's plan (the read-only report of 2026-12-23
   suggests GeoNames, CC BY 4.0, with attribution).
4. **For You from interests.** For You recommends from the interests chosen at sign-up (categories
   only, no level), inside the browse region. The pins are used only by Explore's category tabs;
   the default pins still come from the interests (D-19).
5. **New ranker and feature versions.** The changed candidate rule gets a new `ranker_version` and
   a new `feature_schema` (`rq1-candidate-v3`). The request `context` stores the interests and the
   browse region instead of the pins and the home area. Records under the old versions stay as they
   are, and analyses never pool records of different versions.
6. **No random batches.** For You is not reshuffled at random and has no random exposure (D-36).
   The read-only report's K-14 is void, and ADR 0014 decision 4's open question is closed: there is
   no randomised exposure. Weighted ranking (D-27) and the text-embedding idea stay with T-W8.01.

## Consequences

- One region control for browsing, on the server, the same on the web and the App.
- Sign-up is one step shorter. The onboarding API stops requiring an area (additive: the field
  becomes optional, then unused).
- RQ1: the v0 candidate set changes from pinned categories in the home area to interest categories
  in the browse region. Results are reported per version. T-W8.01 decides how its distance input
  works when the browse region is all of Malaysia.
- The browse region is personal data in the research context of a recommendation request: it is
  deleted with the other recommendation data when research consent is withdrawn (ADR 0014) or the
  account is deleted (ADR 0028).
- The region PR adds data, a migration, settings fields, the picker and the App screens; Explore's
  area parameter and Settings' region row go away.

## Alternatives considered

- **Keep the home area from sign-up.** Asks for a place before anything is shown and ties
  browsing to where someone lives.
- **A region per page (Home and Explore separately).** Two controls that disagree.
- **Keep the region in the URL or on the device only.** It would not follow the user to another
  device or the App.
- **For You from the pins.** Pins arrange Explore; interests are what the person said they like.
- **Random batches on refresh (K-14).** Declined (D-36): it would need its own versions and an
  exclusion rule in every analysis, for little benefit in a short tester round.
