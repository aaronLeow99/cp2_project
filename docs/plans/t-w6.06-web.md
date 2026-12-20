# T-W6.06 Attendance badges on the web

## Goal and decisions

- Add a monochrome earned badge wall to the profile and localize `badge_awarded` in the in-app
  inbox. Use the existing icon set and the frozen `badges_v1` catalogue.
- Implement the documented `GET /users/{username}/badges` read with the same visibility and
  missing-profile response as the profile. Return earned awards only. The UI leaves badge
  progress and the attendance rate out of this release, with the rate pending D-09.
- Move T-W6.05 to Backlog. Profile sharing is outside the research scope and offline research
  takes priority.
- Follow up on Host again. Prefill the original venue only when the host still owns it, preserve
  the ability to edit it, and leave payment details empty. The owner approved the optional
  `owned_only=true` parameter on `GET /venues`. Match the original venue by ID in this
  restricted list. The existing suggestion list and response fields keep their defaults.

## Milestones and verification

- [x] Read stored awards through the badges service and profile visibility check. Verify own,
  shared-member, stranger and logged-out access, equal 404 responses, and the generated client.
- [x] Add the wall and inbox labels in en, zh-CN and ms. Use localized fallback labels for
  unavailable categories. Add new Malay keys to `review.json`. Verify the wall and notification
  in Chromium under production CSP and check keyboard and accessibility behaviour.
- [x] Verify owned venues and default suggestions on PostgreSQL, including a venue from another
  host that the caller can see as a confirmed participant. In Playwright, verify owned,
  missing and other-owned venues, re-selection and empty payment fields.
- [x] Capture 390 and 1440 px zh-CN and ms screenshots of own and other profiles and the inbox,
  under the ignored screenshots directory. Measure the static entry versus PR #51 and W5.
- Review status and CI are tracked in [PR #52](https://github.com/aaronLeow99/cp2_project/pull/52).
  Stop the local containers after verification.

## Verification results

- 49 targeted profile tests passed on PostgreSQL, covering the visibility matrix and identical
  404 responses. The test fixture migrated and dropped its isolated database. The authentication
  route test and the seven import-linter contracts passed.
- 644 web unit tests and four production Chromium profile flows passed. The profile runs also
  cover the badge inbox message, CSP, permission denial and accessibility.
- 50 PostgreSQL activity and venue tests passed. Eight production Chromium history flows
  passed, covering selection by original venue ID, missing or other-owned venues, re-selection
  and empty payment data. OpenAPI and the shared client were regenerated.
- Static entry: 209.84 kB gzip (209,845 bytes), up 101 bytes from PR #51 and down 27.24 kB from
  W5. Profile, Notifications and Create route entries: 5.30 kB, 1.39 kB and 4.85 kB gzip.
- Sixteen local screenshots show self, member, stranger and inbox views in both locales and
  widths. Archive: `frontend/web/screenshots/t-w6.06/t-w6.06-screenshots.zip`.
