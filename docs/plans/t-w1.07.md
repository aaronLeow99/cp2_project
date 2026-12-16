# T-W1.07 Settings shell

**Approved by the owner on 2026-12-16 (answers at the end).** Scope:
- **Web roadmap, T-W1.07:** `/settings/:section`, with Appearance and Language saved to `user_settings`.
  - Exit: switch the theme and the language, then reload `/settings/appearance`.
- **Added by the owner (2026-12-16):**
  - Changing the home area lives here. T-W2.05 left For You's area read-only until this task.
  - For You's area label shows only the area name on phone, with the full name in `aria-label`.
- **Design sources:**
  - web_architecture §4 (route `/settings/account|dashboard|appearance|security|language`, "modal").
  - web_architecture §10 (SettingsDialog: nav plus content).
  - LAYOUT.md "Settings" (section nav on the left).
  - The refined-mono prototype's Settings view.

## Starting point (main bf88b04)

### Database and API

- **`user_settings`** exists since T-W1.06 (migration 0013) and has **no rows**.
  - Columns: `locale` (en, zh-CN, ms; NOT NULL, default `en`), `theme` (system, light, dark; default `system`), `profile_visibility`, `invite_policy`, `email_notifications` and `extra_reminder_offsets`.
  - There is no ORM model yet.
  - PLAN.md note from T-W1.06: "`user_settings` defaults `locale` to `en`: T-W1.07 must write the current UI language when it creates a row."
- **No settings endpoints yet.** system_design §API lists `GET /users/me/settings` and `PATCH /users/me/settings`.
- **`PATCH /users/me`** already changes `home_area_id`. It accepts areas only (`INVALID_HOME_AREA` otherwise).
- **Recommendations follow a home area change without an API change.** The home area is part of the recommendation reuse key (`params_hash`), so a new area gets a new snapshot instead of the 10-minute reuse.

### Web

- **Theme and language:** `main.tsx` applies the OS theme and the browser language. `lib/theme.ts` (`applyTheme`) and `lib/i18n.ts` (`initI18n`) can already switch both at run time.
- **Shell:** "Settings" is a disabled "Coming soon" item in the sidebar, the icon rail and the phone drawer.
- **For You:** the home area is a `<p>` that shows "State · Area" at every width.
- **Area controls:**
  - The area picker (T-W2.05) offers All areas, "All of <state>" and areas.
  - Onboarding uses two native selects (state, then area).
- **Prototype vs our docs:**
  - The prototype shows Settings as a **full page**: section nav on the left, content on the right, with six sections (Account, Hosting, Appearance, Privacy & security, Notifications, Language).
  - Its Appearance section also has an accent colour. That doesn't apply here: D-14 says no accent colour.

## Proposed build

### API (users module; additive; client regenerated)

- **`GET /users/me/settings`:** `{ locale, theme }`.
  - With no row: `locale: null` (follow the browser) and `theme: "system"`. Depends on Q3.
- **`PATCH /users/me/settings`:** `{ locale?, theme? }`. It upserts the row and returns the same shape. Unknown values give 422.
- **Other fields:** `profile_visibility`, `invite_policy`, `email_notifications` and `extra_reminder_offsets` are added to these endpoints by the tasks that use them (W5, W6, W7).
- **Code:** a `UserSettings` model, plus integration tests (no row, partial patch, upsert, 422, signed out 401) and a unit test of the schema.

### Settings page (Q1, Q2)

- **Route:** `/settings/:section`, a lazy route in the signed-in shell. `/settings` opens Account on desktop, and the section list on phone.
- **Desktop (from 768 px):** section nav on the left, content on the right, as in LAYOUT.md.
- **Phone:** `/settings` is a list of sections, and each section is its own screen with a Back link.
- **Account:** home area (Q6).
- **Appearance:** Light, Dark and System as three options with `aria-pressed`, as in the prototype, without the accent colour.
- **Language:** English, 中文 and Bahasa Melayu as three options, plus the prototype's note that activity times always follow Malaysia time.
- **Saving:** a choice is applied and saved at once, with no Save button. If the request fails, the previous value comes back and an error shows inline. The page never shows a save that didn't happen.
- **Shell:** "Settings" becomes a link in the sidebar, the icon rail and the phone drawer. Profile stays "Coming soon".

### Applying saved settings (Q3, Q4)

- **After sign-in:** the shell reads `GET /users/me/settings` and applies the theme and language. A `locale` of `null` keeps the browser language.
- **Signed-out pages:** keep following the OS and the browser.

### Home area (Q6, Q7)

- **Where:** Settings › Account shows "Home area: Selangor · Petaling Jaya" with a Change button.
- **Picker:** the existing area picker in an areas-only mode: state, then area, with no "All areas" and no "All of <state>". Saving uses `PATCH /users/me`.
- **After a save:**
  - The app refreshes the session, recommendations and the For You lists.
  - Explore and Search without an `area` in the URL follow the new home area.
- **For You's area label on phone:** shows only the area name; the full name is given to screen readers (Q7).

### Translations and docs

- **Translations:** a new `settings` namespace in en, zh-CN and ms. The ms keys are queued in `review.json`.
- **Docs:**
  - web_architecture §4 and §10 follow Q1 and Q2.
  - The PLAN.md T-W1.06 note is resolved.
  - PLAN.md status, session log and Known issues are updated.

### Tests

- **Unit:**
  - The settings API hooks.
  - The Appearance and Language sections: saving, rolling back on error, and the language changing at once.
  - The Account section's home area picker in areas-only mode.
  - The shell link.
  - For You's area label: short visible name on phone, full name for screen readers.
- **e2e (mocked API):**
  - The exit: switch the theme and the language, reload `/settings/appearance`, and both are kept.
  - Changing the home area, after which For You shows the new area.
  - Keyboard use of all three sections.
  - axe on each section at 375, 768 and 1440 px in light and dark, including the area picker open from Account.
- **Real API:** the exit, in the demo run.

### Files

- **Backend:** `modules/users/{models,schemas,service,router,repository}.py` and the tests.
- **Web:**
  - `features/settings/{api.ts,components/*}` and `routes/SettingsRoute.tsx`, with their tests.
  - Changes to `app/router.tsx`, `app/layouts/AppShell.tsx`, `routes/ForYouRoute.tsx`, `features/activities/components/AreaPicker.tsx` (the areas-only mode) and the generated client.
  - i18n: `frontend/shared/i18n/*/settings.json`.
- **Dependencies:** none new.

## Questions for the owner

1. **A page or a modal?**
   - web_architecture §4 and §10 say a modal (SettingsDialog). LAYOUT.md and the prototype show a full page with a section nav.
   - A modal needs a page behind it when someone opens `/settings/appearance` directly or reloads it, which the exit test does.
   - **Recommendation: a page in the shell** (desktop: nav and content; phone: list, then a section screen). web_architecture §4 and §10 would change to match.
2. **Which sections now?**
   - The prototype has six sections. web_architecture has five (no Notifications; "Dashboard" instead of "Hosting").
   - **Recommendation:** build Account (home area only), Appearance and Language now. Each later task adds its own section: Dashboard or Hosting (W6), Security and privacy (W7), Notifications (W5). Sections that don't exist yet aren't shown, not even as "Coming soon".
   - Should Account also show the display name, @username and email read-only now? I recommend no: editing them is W6 and W7.
3. **The stored `locale` when the user has never chosen.** The column is NOT NULL with default `en`, so the first row written (for example by changing only the theme) needs a locale.
   - (a) GET returns `locale: null` when there is no row. The web's first PATCH also sends the language currently shown, as the T-W1.06 note planned. Changing the theme first then fixes the language to the one shown.
   - (b) A migration makes `locale` nullable, where NULL means "follow the browser", and Language gets a fourth option, "Use browser language".
   - **Recommendation: (a)**: no migration, and the prototype's three options.
4. **Theme flash on load.** Until `GET /users/me/settings` answers, the page uses the OS theme and the browser language. A user who chose Dark on a light OS sees a light flash on every reload.
   - (a) Accept the flash. Nothing goes in local storage.
   - (b) Keep `{theme, locale}` in local storage, apply it before the first render, and clear it on sign-out. The API stays the source of truth.
   - **Recommendation: (b)**. It holds only display preferences, no personal data.
5. **Sign-out.** **Recommendation:** after sign-out, the sign-in page returns to the OS theme and the browser language. Or should it keep the last user's choice?
6. **How the home area is chosen.** **Recommendation:** the area picker from T-W2.05 in an areas-only mode, the same control as Explore and Search. The alternative is onboarding's two native selects.
7. **For You's area label.**
   - ARIA does not allow `aria-label` on a plain `<p>`, so a literal `aria-label` there is not announced reliably.
   - (a) It stays text. The visible area name is hidden from screen readers, and a screen-reader-only text reads "Your area: Selangor · Petaling Jaya". This gives the same result as the acceptance item.
   - (b) It becomes a link to `/settings/account` with `aria-label="Your area: Selangor · Petaling Jaya. Change in Settings"`. You said the label is read-only on For You; this would still not change the area on the page.
   - **Recommendation: (a)**, unless you want a way to Settings from For You.
8. **Saving.** **Recommendation:** save at once, with no Save button, and roll back on error (see "Saving" above). Or do you want a Save button?

## Owner answers (2026-12-16)

1. A page in the shell, `/settings/:section`; web_architecture follows.
2. Account (home area only), Appearance and Language. Other sections are not shown. Account shows
   no display name, username or email.
3. (a): `locale: null` without a row; the first write sends the language currently shown.
4. (b): theme and language cached in local storage, cleared on sign-out, the API is the source of
   truth. No flash on reload: a small script in `index.html` runs before React and sets the theme.
   If the CSP refuses inline scripts, allow it by hash or make it a small same-origin file; never
   loosen the CSP. An e2e test proves that with a light OS and Dark chosen, the first frame is dark.
5. After sign-out: OS theme and browser language.
6. The T-W2.05 area picker, areas only.
7. (b): For You's area label is a link to `/settings/account`; on phone it shows only the area
   name, with the full name in `aria-label`. For You itself still cannot change the area.
8. Save at once, roll back and show the error beside the control on failure. The home area saves
   only after it is confirmed in the picker.
- Prototype use approved as listed in the conversation: follow its two-column layout, theme cards,
  language options with EN / 文 / MS marks and the time-zone note, and the Account "Home area"
  row; not its accent colour, other sections, account extras, `light` default, settings-page
  sign-out (sign-out stays in the avatar menu) or code and fonts.
- Screenshots also cover the phone's section list and a section screen.

## Decision and progress log
- Early script: no CSP is deployed yet; the planned one (web_architecture §14, `default-src
  'self'`) refuses inline scripts, so `public/theme-init.js` is a same-origin file loaded first in
  `index.html` (no hash needed). The e2e test serves the page with that CSP, stops the app from
  loading and checks that the first animation frame is already dark on a light OS; it fails
  without the script. In dev `main.tsx` also runs before the first paint, so the no-flash test of
  a full load passes either way; the CSP test is the one that proves the script.
- Cache: `lib/display.ts` keeps `{theme, locale}` under `gatherx.display`; the shell applies the
  API's values and refreshes the copy; sign-out clears it and goes back to the OS theme and the
  browser language. A session that expires keeps the copy until the next sign-in (PLAN.md).
- `/settings` on phone is the section list; from 768 px it opens Account (one `matchMedia` check
  at render).
- Home area: `HomeAreaPicker` in `AreaPicker.tsx` (areas only, Save home area confirms). After a
  save the session is updated and recommendations are fetched again; the API already makes a new
  snapshot because the home area is in the reuse key.
- For You's area: a link to `/settings/account` whose `aria-label` carries the full name; the
  visible text is the area name on phone and "State · Area" from 768 px.
- Screenshot review fixed three things: `rounded-3xl` is not in the radius scale (square
  corners), list rows showed below the sticky Save button, and the area name was cut off at 768 px.
- Checks: 315 backend (11 new), 480 web unit, 116 e2e (11 new); initial JS 215.03 kB gzip
  (212.70 before), Settings chunk 3.10 kB, CSS 10.76 kB, theme-init.js 770 bytes.
