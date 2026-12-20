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
  the ability to edit it, and leave payment details empty. The existing venue list includes
  venues owned by other people. Adding an ownership filter is pending owner approval.

## Milestones and verification

- [x] Read stored awards through the badges service and profile visibility check. Verify own,
  shared-member, stranger and logged-out access, equal 404 responses, and the generated client.
- [x] Add the wall and inbox labels in en, zh-CN and ms. Use localized fallback labels for
  unavailable categories. Add new Malay keys to `review.json`. Verify the wall and notification
  in Chromium under production CSP and check keyboard and accessibility behaviour.
- [ ] If the venue filter is approved, verify owned, missing and other-owned venues and ensure
  Host again still leaves payment fields blank and allows venue re-selection.
- [x] Capture 390 and 1440 px zh-CN and ms screenshots of own and other profiles and the inbox,
  under the ignored screenshots directory. Measure the static entry versus PR #51 and W5.
- [ ] Push and open the PR, confirm green CI, and stop the local containers.

## Verification results

- 49 targeted profile tests passed on PostgreSQL, covering the visibility matrix and identical
  404 responses. The test fixture migrated and dropped its isolated database. The authentication
  route test and the seven import-linter contracts passed.
- 644 web unit tests and four production Chromium profile flows passed. The profile runs also
  cover the badge inbox message, CSP, permission denial and accessibility.
- Static entry: 209.84 kB gzip (209,841 bytes), up 97 bytes from PR #51 and down 27.24 kB from
  W5. Profile and Notifications route entries: 5.30 kB and 1.39 kB gzip.
- Sixteen local screenshots show self, member, stranger and inbox views in both locales and
  widths. Archive: `frontend/web/screenshots/t-w6.06/t-w6.06-screenshots.zip`.
