# T-W1.06 Onboarding ExecPlan

Status: done 2026-12-11. Approved the same day with answers to Q1 to Q9 (decision log).

## Goal

A new web user picks a username, a home area and 1 to 5 interests on `/onboarding` before using
the app; anyone can sign in with username or email; the sign-in, register, forgot-password and
reset-password forms use React Hook Form + zod from a new `frontend/shared/schemas` workspace
package (D-16). Acceptance: [roadmap T-W1.06](web-roadmap.md#w1-foundation-and-auth-15-weeks).
T-W1.06 is the last W1 task now (T-W1.07 moved after W2), so its exit is the W1 exit:
sign up, verify in Mailpit, onboard.

## Context (read on 2026-12-11)

- `users` has `email`, `password_hash`, `display_name`, `account_status`, `email_verified_at`;
  no `username`, `bio`, `home_area_id` (§6.1 lists them). `user_interests` (`self_skill` 1..5)
  and `PUT /users/me/interests` exist (T-2.02). `user_settings` and `username_history` do not.
- `regions` (country, state, area; seeded, 0010) and `GET /regions`, `GET /categories` exist.
  `venues.area_id` is a plain FK; the `area` level is checked in code. Same pattern here.
- `GET /users/me` returns `Profile` (`email_verified` added in T-W1.05); `PATCH /users/me` takes
  `display_name`, `home_point` (Android).
- `POST /auth/login` takes `Credentials {email, password}`; rate limit keyed by email; unknown
  account runs a dummy hash (same 401). The frozen Android app sends `email`.
- §9.2 already has `USERNAME_TAKEN` and `USERNAME_CHANGE_TOO_SOON`, so Q6 of
  `t-w0.02.md` §9 (codes in code but not in §9.2) is not touched; Q7 (§7.5 wording) neither.
- Web: `AuthPage` (sign-in and register in one form), `ForgotPasswordPage`,
  `ResetPasswordPage` use `FormData` and native constraints (`required`, `minLength`,
  `type="email"`). `react-hook-form` 7.93.0, `@hookform/resolvers` 7.0.12, `zod` 4.6.7 are
  already web dependencies (web_architecture §2). `frontend/shared/schemas` holds only
  `src/events/activities.ts` (WS types, no package.json, imported by nobody).
- `pnpm-workspace.yaml` already includes `frontend/shared/*`; web Vitest includes only
  `src/**`; e2e runs Vite with routed API mocks (no backend).

## Design

### Backend (additive; Android keeps working)

1. **Migration `0013_onboarding`.**
   - `users.username varchar(20) NULL UNIQUE`, `CHECK (username ~ '^[a-z0-9_]{3,20}$')` (so it is
     lowercase), `username_changed_at timestamptz NULL`, `bio varchar(160) NULL`,
     `home_area_id uuid NULL REFERENCES regions(id)`. NULL username = not onboarded (existing
     users, Android sign-ups).
   - `user_settings` as §6.1 (`user_id` PK FK CASCADE, `locale`, `theme`, `profile_visibility`,
     `invite_policy`, `email_notifications`, `extra_reminder_offsets` with CHECKs and defaults).
     Table only, no rows (Q3).
   - `username_history (old_username PK, user_id FK CASCADE, changed_at)`: created empty; used
     by T-W6.05.
   - Upgrades from empty and from 0012; downgrade drops them.
2. **Profile.** `Profile` gains `username`, `bio`, `home_area_id` (nullable). `PATCH /users/me`
   accepts `username` (trimmed, lowercased, regex), `bio` (<= 160) and `home_area_id` (must be
   an `area` region, else 422 `VALIDATION_FAILED`). Username taken (also an `old_username` in
   history) -> 409 `USERNAME_TAKEN`, from the unique constraint, so a race also gives 409.
   Setting a username when one is already set -> 422 until T-W6.05 builds changes (Q4).
   Reserved usernames (`gatherx/modules/users/reserved.py`, a constant set: the owner's list
   plus every first path segment of the web routes that fits the username pattern) also answer
   409 `USERNAME_TAKEN`, so the list is not exposed. Sign-up takes no username today; the check
   runs wherever a username is set (onboarding now, the T-W6.05 change later).
3. **Sign-in with username.** `POST /auth/login` body: `password` plus exactly one of `email`
   or `username` (Q1). Unknown username runs the dummy hash and answers the same 401. The rate
   limit counts per account when the identifier resolves, else per normalised identifier, so
   alternating email and username does not double the attempts (Q2).
4. `make gen-client`, client regenerated; `docs/api/openapi.json` updated.

### Shared schemas (D-16)

5. `frontend/shared/schemas/package.json`: `@gatherx/schemas`, private, `type: module`,
   `exports: ./src/index.ts`, dependency `zod` 4.6.7 (same version as web, no new package),
   like `@gatherx/i18n`. Files: `src/auth.ts` (sign-in, register, forgot, reset),
   `src/onboarding.ts`, `src/index.ts`. Rules mirror the backend (email <= 254, sign-in
   password 1..128, new password 12..128, display name 1..100 trimmed, username regex after
   lowercasing, bio <= 160, interests 1..5 distinct categories with skill 1..5). Error messages
   are i18n keys (strings), translated by the web; no browser APIs, no React.
   `src/events/activities.ts` stays as it is.
6. Schema unit tests `frontend/shared/schemas/src/*.test.ts`, run by the web Vitest (its
   `include` gains `../shared/schemas/src/**/*.test.ts`), plus a test that the package source
   uses no `window`, `document`, `localStorage` or DOM types.

### Web

7. **Form migration** (`AuthPage`, `ForgotPasswordPage`, `ResetPasswordPage`, and the resend
   form of `VerifyEmailPage`, Q9): `useForm` +
   `zodResolver(schema)`; same fields, labels, autocomplete, submit flow, notices, server errors
   and existing tests. Validation shows inline translated messages under the field
   (`aria-invalid`, `aria-describedby`, focus moves to the first invalid field) with `noValidate`
   instead of the browser bubbles (Q5). The sign-in field becomes one "Email or username"
   input (`type="text"`, `autoComplete="username"`): a value with `@` is sent as `email`,
   otherwise as `username` (Q1); register keeps an email field.
8. **`/onboarding`** (`features/onboarding/`), in the auth layout (no shell): username (rules
   note), state then area (`<select>` pair from `GET /regions`), interests: categories from
   `GET /categories` as toggles, 1 to 5, each with a required skill 1 to 5 (Q6). Submit: `PUT
   /users/me/interests`, then `PATCH /users/me {username, home_area_id}` last, so a set
   username means onboarding is done. `USERNAME_TAKEN` shows on the username field.
9. **Guard.** Signed-in users with `username === null` are sent from guarded routes to
   `/onboarding?next=<path>`; `/onboarding` sends onboarded users on to `next` (safe) or `/`.
   `/verify-email`, `/reset-password`, `/forgot-password` are not redirected. Existing web users
   and admins without a username onboard on their next visit (Q7).
10. i18n keys in en, zh-CN, ms (ms listed in `review.json`).

## Milestones (one commit each, each with checks; screenshots for web commits)

| # | Commit | Work | Validation |
|---|---|---|---|
| 1 | `docs(plan): approve T-W1.06` | this plan with answers | — |
| 2 | `feat(users): add onboarding columns and tables` | migration 0013, models | upgrade from empty and from 0012, downgrade; CHECK and unique tests |
| 3 | `feat(users): username, bio and home area on the profile` | schemas, service, repository, reserved names, router; client | unit: reserved list holds the owner's names and every web first segment; integration: set, taken (case variants, history, reserved), concurrent same name -> one 409, area level, second set 422, Android `PATCH` unchanged |
| 4 | `feat(auth): sign in with username` | login body, rate limit key; client | integration: username and email sign-in, unknown username same 401 and dummy hash, shared limit, email-only body still works |
| 5 | `feat(schemas): add the shared form schemas package` | `@gatherx/schemas`, tests, Vitest include | schema tests; no browser API test; `pnpm install` lockfile diff only the new importer |
| 6 | `refactor(auth): move auth forms to React Hook Form and zod` | three pages and the resend form | existing tests green plus inline validation tests; axe; screenshots |
| 7 | `feat(onboarding): onboarding page and guard` | page, guard, i18n | component, guard and e2e (mocked API): sign in -> `/onboarding` -> `/`; axe 375/768/1440 light and dark |
| 8 | `docs(plan): close T-W1.06` | PLAN.md, roadmap if needed | — |

Every commit: `make lint test` (`pnpm check`), web checks, `make gen-client` no diff.
Screenshots per web commit to `frontend/web/screenshots/<hash>/`: sign-in, register, forgot,
reset, onboarding (empty, filled, username taken) at 375, 768, 1440, light and dark.

## Questions for the owner

- **Q1. Login body.** (a) `password` + exactly one of `email` or `username` (recommended:
  explicit, Android unchanged); (b) one new `identifier` field holding either.
- **Q2. Rate limit.** Count per account when the name resolves (recommended), or per typed
  identifier (simpler; alternating email and username gives twice the attempts).
- **Q3. `user_settings` rows.** Create the table now with no rows; T-W1.07 writes a row on the
  first change and reads defaults when none exists (recommended: nothing reads it before
  T-W1.07, and a stored default `locale` would override the browser language). Or backfill a
  row per user and insert one at sign-up.
- **Q4. Username input.** Lowercase what the user types (`Aaron_1` -> `aaron_1`; recommended)
  or reject capitals. No reserved names now (public URLs use `/u/{username}`, so no route
  clash); a second set returns 422 until T-W6.05.
- **Q5. Validation display.** Inline translated messages from zod with `noValidate`
  (recommended; consistent across browsers and the later Android app) or keep the browser's own
  bubbles and use zod only on submit. Inline adds a few i18n keys.
- **Q6. Skill on onboarding.** Each chosen interest needs a skill 1 to 5 (the API already
  requires it, RQ3 uses it). Required with no preselected value (recommended, avoids a default
  bias in RQ3 data) or preselect 3.
- **Q7. Existing accounts.** Web users without a username (including admins) are sent to
  onboarding on their next visit; Android is not affected. Confirm.
- **Q8. W1 exit test.** The exit names Mailpit, but web e2e has no backend. (a) Mocked e2e for
  sign-in -> onboarding plus the existing backend Mailpit smoke for verification, no CI change
  (recommended now); (b) a new real-stack Playwright job (API, PostgreSQL, Redis, Mailpit in
  CI): a CI change, its own task.
- **Q9. Verify-email resend form** (`VerifyEmailPage`) also uses `FormData`. Move it to RHF +
  zod in this task for consistency (small), or leave it (not named in D-16).

## Risks

- `PATCH /users/me` and `POST /auth/login` are public API changes (additive): Android sends
  neither `username` nor a body without `email`, so it is unaffected; tests pin that.
- Concurrent onboarding with the same username: decided by the unique constraint, tested on
  real PostgreSQL.
- Form migration could change behaviour: existing tests stay unchanged and must pass before
  new tests are added.

## Decision log

- 2026-12-11 Q1: `password` + exactly one of `email` or `username`. The web keeps one input
  and sends it as `email` when it contains `@`; Android keeps sending `email`.
- 2026-12-11 Q2: the login limit counts per account when the identifier resolves.
- 2026-12-11 Q3: `user_settings` table only, no rows.
- 2026-12-11 Q4: input lowercased; reserved names in a backend constant file with tests:
  admin, administrator, root, gatherx, support, help, official, staff, moderator, system, api,
  null, undefined and the web's first route segments (login, signup, settings, ...); a hit
  answers 409 `USERNAME_TAKEN` (no separate code, so the list is not exposed); a second set
  answers 422 until T-W6.05.
- 2026-12-11 Q5: inline translated messages under the field.
- 2026-12-11 Q6: skill 1 to 5 required per interest, nothing preselected.
- 2026-12-11 Q7: confirmed; existing web accounts (admins too) onboard on their next visit.
- 2026-12-11 Q8: mocked e2e plus the backend Mailpit smoke now; a real-stack e2e task is added
  to W8 (T-W8.07) and must be done before the pilot (T-W8.06 needs it).
- 2026-12-11 Q9: the `VerifyEmailPage` resend form moves to RHF + zod too.

## Progress

- [x] Read §6.1, §9.2, §9.3, roadmap W1, D-16, users and auth modules, web auth forms, guards,
  regions and categories APIs.
- [x] Owner answered Q1 to Q9 and approved the plan.
- [x] 281d11c docs(plan): approve T-W1.06
- [x] 41c61af feat(users): add onboarding columns and tables
- [x] 44b4879 feat(users): username, bio and home area on the profile
- [x] 0e44317 feat(auth): sign in with username
- [x] 951e660 feat(schemas): add the shared form schemas package
- [x] 4a1f9d6 refactor(auth): move auth forms to React Hook Form and zod
- [x] edb2611 feat(onboarding): onboarding page and guard
- [x] docs(plan): close T-W1.06

## Differences from the plan

- Schema tests are in `frontend/web/src/lib/schemas.test.ts` (as the i18n package's guards are),
  not in the package with a Vitest include: a test file outside `web` cannot resolve `vitest`.
- The concurrent-username test is in `tests/backend/concurrency/test_username.py` (threads on
  real PostgreSQL through the service), not an API test.
- The sign-in field's label and the wrong-credentials text now mention the username; the
  existing tests changed only those strings. The short-password message reads "This password is
  too short." because the note under the field already says "Use at least 12 characters."
- `FieldError` (in `features/auth/components/AuthLayout.tsx`) renders a field's message; the
  onboarding page reuses it and the auth layout. No new `components/ui` primitive; the area
  selects are native `<select>` styled like the input.
