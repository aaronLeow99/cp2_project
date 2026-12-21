# T-W6.03 Profile page and editing

Status: approved by the owner. The stats privacy fix merged separately in PR #48. Web work
started from green main `4b75abb`, its merge commit.
Inputs: system design §9.1 and INV-23, ADR 0023, the W6 roadmap, the T-W6.01 and T-W6.02
plans, the approved sample layout and the refined-mono prototype.

## Owner decisions

1. **Avatar crop.** Pin `react-easy-crop@6.2.5` (MIT, approximately 7 kB minified and gzipped
   for the package). Load it and its CSS only when the owner opens the edit dialog. Use
   `disableAutomaticStylesInjection` with the standalone CSS, verify zero violations under the
   production CSP and report the editor chunk's gzip size in the Web PR.
   [Package and license](https://www.npmjs.com/package/react-easy-crop/v/6.2.5)
   [Package size](https://bundlephobia.com/package/react-easy-crop)
2. **Public stats prerequisite.** Fix the T-W6.01 privacy issue in a small backend PR.
   Apply History's public, ended and verified-attended activity rules before both non-owner
   aggregates. The owner's stats continue to include their own verified attendance across
   activity visibilities. Cover attendance made up only of unlisted and invite-only activities:
   both an authorized member and a stranger receive empty aggregates, while the owner sees
   their counts. Merge this PR before starting the Web profile.
3. **Groups audience.** Groups is for the owner only, using the existing signed-in endpoints.
   Other authorized viewers land on History.

D-09 remains pending. The existing rate API is retained and the rate and its numerator and
denominator are omitted from the UI for every viewer, including assistive text.

## Layout and data

| Surface | Refined-mono reference | Planned implementation |
| --- | --- | --- |
| Profile header | Cover, overlap avatar, identity and joined metadata | Lazy `/u/:username`, opened from the existing profile navigation and direct links. Use `GET /api/v1/users/{username}` for banner, avatar, name, handle, bio, member since and optional home area. Use the app's monochrome tokens and empty media fallbacks. Only `relation=self` shows edit controls. |
| Groups | “Next on your calendar” compact group rows | First tab for self. Reuse personal RSVP and hosted activity reads plus existing activity detail for links. Show up to three soonest published activities the owner hosts or is confirmed for, with an end time in the future. Deduplicate by activity ID and exclude cancelled, waitlist and pending offers. Use activity title and Malaysia date/time, with no venue address. |
| History | “Recent activities” compact date and activity rows | Default tab for other authorized viewers. Read `/users/{username}/history` with its cursor. Self can see the existing outcomes. Others get public, ended activities the subject hosted or verifiably attended, without outcomes including absence or `unknown`. Keep filtering server-side and use existing ordinary activity links. |
| Stats | Activity heatmap and category radar in two cards | Read `/users/{username}/stats` on tab activation. Draw both charts in SVG using verified attendance counts. Use the latest 20 weeks ending today in Malaysia per the approved layout, with the prototype's weekday and month treatment. The prototype demo uses 16 weeks and the API supplies 52 weeks. The radar uses all-time category counts from the API and names from the category catalogue. Show the pilot categories and group remaining categories under Other. |
| Settings | “Privacy & security” section | Reuse the Settings layout and `GET/PATCH /users/me/settings`. Add one labelled radio group in the Privacy & security section. Save only `profile_visibility`, show pending and result states, and restore the saved choice if the write fails. Scope query caches to the signed-in account and revalidate the profile view when returning from Settings. |
| Edit dialog | Owner-only “Edit profile” and change-photo / change-cover controls | Use the existing Dialog primitive and generated profile and media clients. Stage the crop locally and use existing server writes for display name, bio and images. Use the server's 100-character display name and 160-character bio bounds. Leave area editing in Account settings. |

Use URL state for the selected tab. The service response supplies the viewer relation. The
anonymous profile uses a public layout and calls only public
profile and category reads. Only a confirmed self view mounts loaders for personal groups or
edit. Partition profile, history and stats queries by viewer and username and cancel requests
when either changes. Revalidate the header before showing previously loaded panels on a return
visit or focus. A 404 from any profile data request clears the page's profile data and shows the
same neutral “User not found” view as a missing username. Hidden, unknown and deactivated
profiles share this screen and the same navigation, without a name, avatar, visibility hint, or
sign-in prompt that appears only for one of those cases. Handle 401 and transient errors on
their existing paths. T-W6.05 owns the profile share renderer and OG.

### Visibility copy

Localize the option label and one sentence for each choice in English, Simplified Chinese and
Malay. Add Malay keys to `frontend/shared/i18n/review.json`.

| Value | Meaning to translate |
| --- | --- |
| `everyone` | Anyone, including people who are signed out, can see your profile. |
| `members` | You and people who have hosted or held a confirmed place at the same activity as you can see your profile, whether the activity is past or upcoming. |
| `private` | Only you can see your profile. |

### Accessible charts and editing

- Give each chart a visible title and summary. Use a labelled heatmap legend with count
  ranges and an expandable semantic date/count table including zero days. Provide a visible
  category/count list for the radar, with the same values as the plotted axes. Keep duplicate
  decorative SVG geometry out of the accessibility tree. Check keyboard access and the screen
  reader output for a nonzero day, a zero day, a category count and the empty state in each chart.
- Crop avatars at 1:1, with pointer/touch drag, keyboard movement, and a labelled zoom control.
  Both crop options use Canvas for the cropped output blob. Check format and input size before
  preview and release object URLs on cancel, retry or close. Upload through T-W6.02 with CSRF,
  server size and pixel limits, WebP re-encoding, metadata stripping and authorized image URLs.
  Use the existing banner upload/replacement flow for the 3:1 banner. Keep text and media save
  results independent so a failed write can be retried without resending a successful write.
- For the library option, disable automatic style injection and bundle its standalone CSS
  with the lazy editor. Use a stable dialog size while mounting the cropper. Check the actual
  production page for zero CSP violations while opening, dragging, zooming and saving.

### Prototype features deferred

- A public-preview switch and separate toggles for upcoming groups, history and stats lack
  matching view/switch contracts. Real owner, member, stranger and anonymous sessions exercise
  the one existing visibility policy.
- Other people's upcoming groups, public interests and interest chips, country/free-text
  region, and headline hosted/explored totals have no fields in the public profile contract.
  Do not derive lifetime numbers from paginated history or display sample data. Keep account
  area selection in its implemented flow and keep the existing username as read-only identity.
- The six-month trend, attendance/hosting rings and demo export have no approved UI contract
  for this task. The rate stays gated by D-09. The badge UI belongs to T-W6.06 and uses its
  server catalogue. Username changes and public sharing belong to T-W6.05. The prototype's
  partial private card is replaced by the common 404 page specified for this task.

## JavaScript budget

All figures are decimal kB gzip. W6 starts at 237.08 and may add 4.00 in total, so its ceiling
is 241.08 alongside the absolute limit of 250. T-W6.02 measured 238.11, leaving 2.97 of the W6
budget. Estimate T-W6.03 at **+0.8–1.6** on the first screen, for **238.91–239.71** total. The
increase is chiefly shell links and eagerly loaded translations.

Estimate the lazy profile route at **6–9 kB gzip of JS**, including the header, tabs, query glue,
history and the two SVG charts. For reference, the current Settings route is 4.57 kB gzip.
Estimate the separate editor at **9–12 kB gzip of JS** with the library, including its about
7 kB package cost, or **3–5 kB gzip** with a custom Canvas UI. These estimates exclude shared
chunks already on the first screen and report editor CSS separately. In the implementation
PR, run the production build and `pnpm --filter web size`, then report measured initial JS,
profile JS, editor JS and editor CSS. Verify that the initial graph includes neither the
profile UI nor the cropper, and that the cropper is absent on a read-only profile visit.

## Milestones and validation

Expected Web entry points are `frontend/web/src/app/router.tsx`, the new
`routes/ProfileRoute.tsx` and `features/profile`, and the existing settings feature. The API
scope correction belongs in `backend/src/gatherx/modules/profiles/service.py` with profile
integration tests. It uses the existing helpers from activities, RSVP and check-in.

- [x] Approve the decisions above. Address the public Stats scope at the service boundary if
  approved. With PostgreSQL, test a public ended event, a private event, a still-running event,
  a cancellation, a verified no-show and an unknown label across self, member, stranger and
  anonymous. Assert that non-owner stats count only allowed attendance and history carries no
  private outcomes. Recheck identical 404s and unchanged self results.
- [x] Build lazy profile, tabs, and visibility settings. Test direct linking, existing members
  from a past or upcoming shared activity, a waitlist-only viewer, signed-out access, URL tab
  state, history pagination, account switching, visibility change, empty states and retry.
  Check the heatmap near midnight in Malaysia with the browser set to a different timezone.
  Assert that denied views show the generic 404 even after an earlier allowed visit. Exercise
  public tabs with only public reads and verify the existing T-W6.01 activity name rules.
- [x] Build the editor under the approved crop choice. Test cancel, keyboard and touch crop,
  edited image refresh, a rejected upload, partial save and retry. Run Web lint, types, unit
  tests, production build, bundle checks, Playwright and axe. Run the backend checks and client
  generation if the approved service change is included.
- [x] Capture a screenshot set at **390 px** and **1440 px** in **zh-CN** and **ms**. In
  each language and width, show self (including the edit/crop dialog), a shared-activity
  member on a `members` profile, a stranger on an `everyone` profile, and the same stranger
  on a `private` profile's 404. Capture History and Stats in the permitted non-owner visits,
  Groups in the owner's visit and the visibility options in Settings. Check light and dark,
  compare hidden and nonexistent screens, and keep screenshots in the normal local review
  directory.

## Web implementation results

- The production build measured 241.05 kB gzip of initial JavaScript, 6.01 kB for the profile
  entry chunk and 9.79 kB for the editor entry chunk. The editor also loads 0.50 kB of CSS.
  Shared form and validation chunks load on first use. The browser test checks that the editor's
  JS and CSS are absent until opening it. The W6 cumulative initial increase is 3.97 kB.
- The editor keeps the Radix focus trap and restores focus on close. Its own stylesheet provides
  the scroll lock in place of the overlay's injected stylesheet. Chromium verifies the production
  CSP during editing and uploading, including keyboard movement, touch dragging and retry.
- The browser tests check the accessibility tree for the daily count table and category/count
  pairs. The browser runs in UTC and checks that the heatmap uses the next calendar date just
  after midnight in Malaysia. The review run captured 32 screenshots, eight for each of the
  four locale and width combinations. The screenshots use deterministic image and role fixtures.

## D-09 attendance rate follow-up

After D-09 approval, add a compact attendance-rate card at the start of the owner's
existing Stats tab. Reuse `show_up_rate` from the existing profile stats endpoint.
If fewer than three outcomes qualify, show the translated “Insufficient records.”
Other viewers see the existing charts without the card. Format a returned rate as a
locale-aware percentage with up to one decimal place.

Keep the endpoint's response shape. Check end time and activity status, the booking's
confirmed-seat and cancellation history, and the current verified outcome before
counting it. Cover exclusions and non-owner access in PostgreSQL-backed tests. Verify
both owner states and other-viewer privacy at 390 and 1440 px in Chinese and Malay.
Save screenshots under the ignored `frontend/web/screenshots/` directory.

The real-stack browser journey passed all twelve visibility cases. Four Chromium
review combinations passed, with owner accessibility checks at 375 and 1440 px.
Screenshots are in the local `frontend/web/screenshots/d09-review/` directory.
The production static entry measured 209,848 bytes gzip (+3 bytes from the W6
exit) and the profile route chunk measured 5,463 bytes gzip.
