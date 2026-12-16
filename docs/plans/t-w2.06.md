# T-W2.06 Activity page

Approved for implementation. Base: merge of PR #5 on main. Follow INV-20 and ADR 0013.

## Goal and decisions

- Signed-in, onboarded users can open `/a/:slug` from a card or direct link. Signed-out users
  go to `/login?next=`. T-W3.05 delivers the public preview.
- Return the host display name and a server-built Maps URL. Hosts and current seat holders
  can see the address and Maps link. Previous RSVP holders can open ended and cancelled
  activities without regaining location access. W6 suppresses private host names.
- Follow the approved Detail reference structure. Use a tinted category cover with title and
  date, three summary cards, the minimum-player message, and grouped detail rows. Show
  approximate location with the shared translation. Show counts and the viewer's own place
  status. Put the host in a fixed phone bar and the host and place in a right column from
  1024 px. Booking actions arrive in W3.
- Keep active tabs visible in horizontally scrolling lists, including direct links at 375 px.

## Milestones and validation

- [x] Add the read projection and test permissions, past RSVPs and query counts. Regenerate OpenAPI.
- [x] Build and route the localized page. Verify states, login return, tab scroll and axe.
- [x] Capture member and non-member views at 375, 768 and 1440 px in light and dark.
- [x] Run full local checks. Verify the activity chunk and the 250 kB initial JS budget.
- [x] Update PLAN and submit a short PR to main.

## Progress

- 2026-12-16: PR #5 merge CI passed both jobs. The single Playwright test for Retry after a
  malformed recommendation response passed 20/20 on the merge commit with retries off.
- 2026-12-16: Backend 297 tests, Web 381 unit tests and 88 regular browser tests passed. The
  12 activity screenshots use seeded local data. The generated client and OpenAPI are stable
  after regeneration. Production starts at 209.08 kB gzip. The 3.05 kB ActivityRoute chunk
  is loaded on navigation to the detail route.
