# ADR 0025 Android rebuild runs alongside the web

Accepted 2026-12-21 (D-25, D-28, D-29). Amends ADR 0010 decision 2.

ADR 0010 froze `frontend/mobile/` until the web was finished. The owner has unfrozen it: the
Android rebuild (A1, plan `docs/plans/a1.md`) now runs in the same session as the W7 web work, one
task and one pull request at a time, each merged before the next opens. The web remains the
product and stays first when a choice has to be made.

## Decisions

1. `frontend/mobile/` may be edited for A1 tasks only. New mobile dependencies still need owner
   approval (D-13); the approved list is in the plan.
2. The mobile app uses the same API, the generated client, `frontend/shared/i18n` and
   `frontend/shared/schemas`. Backend changes stay additive for both clients: existing endpoints and
   bearer auth keep working.
3. WebSocket. `POST /api/v1/ws-tickets` also accepts a Bearer access token. The ticket records its
   origin (cookie or Bearer). `/ws/me` skips the Origin check only for a Bearer ticket; a cookie
   ticket is checked as before, and a ticket cannot be used with the other origin's rules. Tests
   cover a cookie ticket with a missing or wrong Origin, a Bearer ticket without an Origin, and
   no reuse across origins. This is a public API and WebSocket change approved by the owner
   (D-28). The legacy `/ws/activities/{id}` route stays until A1.08, which removes it together
   with its documentation and tests.
4. Push uses Expo's push service with FCM. Notification text is localised (en, zh-CN, ms) and holds
   nothing identifiable (no title, place, time or names); the detail loads inside the app after
   sign-in.
5. Links use the `gatherx://` scheme, and email links open in the browser, until the domain is
   chosen (D-04).
6. Distribution is a locally built, sideloaded release APK. The signing key stays outside the
   repository (plan section 9). No Play Store, no iOS.

## Alternatives rejected

Waiting for W8 (the pilot is paused, D-25); a separate mobile session (two sessions would break the
one-open-PR rule); FCM directly from the backend (a new dependency and a rewrite of tested provider
code); accepting the Bearer header directly on `/ws/me` (the access token carries no session
family, so a logout could not close the socket).

## Consequences

Two clients to keep in step with the API, with the web still leading. `/ws/activities/{id}` is
supported until A1.08. The `AGENTS.md` freeze rules are replaced by this ADR.
