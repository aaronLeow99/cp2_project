# T-W5.04 Calendar

## Goal

Add a signed-in calendar at `/calendar?view=&date=` with Monday-first month and week views in
`Asia/Kuala_Lumpur`. Show the viewer's confirmed bookings, waitlist entries, live seat offers,
and hosted activities. Distinguish these states and show each activity once. Each event has an
iCalendar download and a Google Calendar link. Both are one-time exports. Imported events do
not automatically sync with GatherX.

The acceptance criteria are in [the web roadmap](web-roadmap.md). The route, dependency list,
and initial JavaScript budget are in [the web architecture](../architecture/web_architecture.md).
[ADR 0022](../adr/0022-notification-channels.md) defines the iCalendar fields, UID, and sequence.

## Decision log

- 2026-12-19. GitHub Actions passed on `main` at `74212df` after the merge commits for #37 and #38.
  The work branch is `web/t-w5.04`, based on that commit.
- 2026-12-19. Approved `fullcalendar` 7.2.0 and `temporal-polyfill` 1.0.9 (both MIT).
  FullCalendar 6 injects inline styles and needs a CSP nonce. Use FullCalendar 7's standalone
  CSS with the GatherX palette and its native named time zone support. Keep the packages in
  the calendar chunk and test the production route under the existing CSP.
  [FullCalendar 6 CSP](https://legacy.fullcalendar.io/v6/content-security-policy) ·
  [FullCalendar 7 JavaScript migration guide](https://fullcalendar.io/docs/upgrading-from-v6-js)
- 2026-12-19. The production calendar e2e detected two `style-src-elem` violations from the
  existing shared Sonner 2.0.8 bundle. The owner approved a separate `pnpm patch` commit that
  removes the runtime style injection and imports Sonner's exported same-origin stylesheet.
  Test the login, Explore, activity, create, chat, notifications, settings, and calendar pages
  and an RSVP toast under the policy in web architecture §14.
- 2026-12-19. Extended production checks exposed Zod's runtime `eval` probe on form routes.
  Configure the Web entry to use the existing non-JIT parser directly. The shared schemas and
  validation rules stay the same. [Zod CSP configuration](https://zod.dev/compile#content-security-policy)

## Milestones

1. **Activity data and exports.** Reuse `/users/me/rsvps`, hosted activity search with `mine=true`,
   and existing activity detail for the information missing from a personal RSVP. Respect page
   cursors and scope query caches to the signed-in account. Add the existing design's activity
   iCalendar endpoint and reuse T-W5.01's generator, configured origin, and UID format. Use current
   activity times and `schedule_version`. Verify access for hosts and eligible RSVP holders, denial
   for other accounts, a stable UID, a changed sequence after a schedule change, and escaped text
   with the exact allowed field set. Verify the Google template parameters contain only the title,
   start and end, and the activity page URL as event data.
2. **Calendar route.** Enable the existing Calendar navigation item and load the library through
   the lazy route. Put the month/week choice and date in the URL. Show the selected activity and
   its export controls alongside the grid on desktop and below it on phones. Reuse interface
   tokens and localize labels in en, zh-CN, and ms, including the new ms keys in `review.json`.
   Verify direct links, keyboard controls, empty/loading/error states, and Malaysia time in a
   browser set to a different time zone. Check light and dark themes and run axe.
3. **Review and delivery.** Capture 390 px and 1440 px screenshots in zh-CN and ms covering month,
   week, empty, and export controls. Run the backend checks, API client regeneration, web checks,
   production build, and `pnpm --filter web size`. Confirm initial JavaScript is below 250 kB gzip
   and that the FullCalendar bundle loads on `/calendar`. Update `PLAN.md`, push the branch, open
   the PR, and verify its CI on the pushed commit.

## Checklist

- [x] Check merge order, green `main`, and source branch.
- [x] Resolve dependency approval and pin both versions.
- [x] Implement event data, both exports, the route, and translations.
- [x] Verify the calendar export field whitelist, RSVP access, and UID/SEQUENCE on PostgreSQL.
- [x] Capture 16 review screenshots and check the production JavaScript budget. Initial JS is
  240.76 kB gzip. The lazy calendar JS chunk is 84.61 kB gzip and its CSS is 4.26 kB gzip.
- [x] Verify zero CSP violations on all eight production routes and capture the styled RSVP toast.

The review gate is the [GitHub Actions result for the task branch](https://github.com/aaronLeow99/cp2_project/actions?query=branch%3Aweb%2Ft-w5.04).
