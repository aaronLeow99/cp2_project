# GatherX OWASP ASVS Level 1 Verification Record (Pre-Deploy T-W7.05)

Date: 2026-12-24 (updated 2026-12-25; dependency audit repeated 2026-12-30)
Scope: Pre-deploy security verification defined in `docs/plans/deploy-azure.md` §7 and
`docs/plans/web-roadmap.md` T-W7.05 (security part).
Rule: Only controls directly inspected in code, tests, or the local deployment rehearsal are marked
**verified** or **finding**. Every uninspected control is explicitly marked **not verified**.

## Summary of Open Findings and Decisions

| Severity | Finding | Call Path & Reachability | Status / Disposition |
|---|---|---|---|
| High (3) + Moderate (10) | `pnpm audit`: `decode-uri-component@0.2.2` (`GHSA-qr28-fpjm-wq7f`, patched `>= 0.5.1`) and `domutils@3.2.2` (`GHSA-42h4-gpjh-8xhf`, `GHSA-67qx-9g9r-35qr`, patched `>= 4.1.0`), plus 10 moderate advisories (`decode-uri-component`, `minimatch`, `css-what`, `domutils`). | **Mobile workspace (`frontend/mobile`) only (`frontend/web` and `frontend/shared` have 0 findings).**<br>- `decode-uri-component@0.2.2`: `frontend/mobile -> expo-router@57.0.32 -> query-string@7.1.3 -> decode-uri-component@0.2.2` (also via `@expo/cli` / `@expo/router-server` in build tools). Runtime `expo-router` parses incoming URLs/deep links and search params (`useLocalSearchParams`, `router`). **Potentially reachable** client-side via a crafted deep link with long percent-encoded runs (client CPU DoS only; no server/Web impact).<br>- `domutils@3.2.2`: `frontend/mobile -> react-native-svg@15.15.4` (direct and via `lucide-react-native@1.89.0`) `-> css-select@5.2.2 -> domutils@3.2.2`. App only renders bundled static `lucide-react-native` icon components; `SvgCss`/`SvgXml` (`removeSubsets()`) and `getFeed()` are not used anywhere in `frontend/mobile/src`. **Not reachable** in current App code. | **Kept for the release APK** (owner). Look again at the next Expo upgrade. |
| Low / Unreachable (1) | `uvx --from pip-audit==2.10.1 pip-audit`: `pillow 13.0.0` (`CVE-2026-137940` / `GHSA-rr9w-vmjp-9cg9`, `ImageMath` `INT32_MIN / -1` or `% -1` SIGFPE on mode-`I` TIFF). No upstream fix version published yet (`fix_versions: []`). | **Not reachable in GatherX:** `backend/src/gatherx/modules/media/images.py` restricts `Image.open(..., formats=("JPEG", "PNG", "WEBP"))` (TIFF rejected) and the codebase never imports or calls `PIL.ImageMath`. | **Accepted by owner** pending upstream release; **re-check before deployment** whether a patched Pillow version is available. |
| Resolved | Uvicorn default access log printed proxied client IP and concrete paths to stdout. | Added `--no-access-log` to `api` in `compose.prod.yaml`. Verified live with `uvicorn gatherx.main:app --no-access-log` that `uvicorn.error` and structlog (`request_completed`, `request_failed`) still log normally with no client IP, path, or query string, while Nginx `access_log` records `$request_method $uri $status $request_time` only. | **Closed** (owner approved). |

## Verification Matrix (ASVS 4.0.3 L1)

### V1 Architecture, Design and Threat Modeling
- **V1.4 Access control architecture — verified:** All 90 FastAPI routes (89 HTTP + 1 WebSocket,
  after #97, #105, #108, #115, and removal of legacy `/ws/activities/{activity_id}`) were
  inventoried from `gatherx.main.app`:
  - 67 private HTTP routes depend on `require_user_id` or `require_access`
    (`backend/src/gatherx/core/security.py`), including `PUT /api/v1/users/me/username`,
    `POST /api/v1/auth/change-password`, `GET /api/v1/activities/{activity_id}/risk`, and
    `DELETE /api/v1/users/me`.
  - 4 optional-auth routes (`GET /api/v1/users/{username}`, `/history`, `/stats`,
    `GET /media/{kind}/{file_id}.webp`) depend on `optional_user_id`, which rejects revoked or
    invalid credentials with `401` rather than falling back to anonymous access.
  - 18 public/custom routes: 9 auth lifecycle routes, 3 read-only reference catalogs
    (`/api/v1/categories`, `/api/v1/regions`, `/api/v1/activity-tags`), 3 public share routes
    (`/share/activity/{slug}`, `/api/v1/share/activity/{slug}`, `/click`), `POST /api/v1/ws-tickets`
    (custom cookie+CSRF or Bearer+refresh verification), and 2 health endpoints (`/health/live`,
    `/health/ready`).
  - 1 WebSocket route (`/ws/me`) enforces live-session and membership checks (legacy
    `/ws/activities/{activity_id}` removed per ADR 0025 / D-28).
- **V1.2, V1.5–V1.14 (other architecture items) — not verified.**

### V2 Authentication
- **V2.1–V2.4 Password hashing & credential handling — verified (code inspection):** Passwords are
  hashed with Argon2 via `pwdlib` (`argon2-cffi`), verified against a dummy hash when an account
  does not exist (`backend/src/gatherx/modules/auth/service.py`).
- **V2.2 General authenticator security / rate limiting — verified:** Per-account Redis rate limits
  in `auth/service.py` (`login` 10/60s, `register` 5/60s, `resend` 3/900s, `forgot` 3/900s,
  `current_password` 5/900s shared by `POST /api/v1/auth/change-password` and
  `DELETE /api/v1/users/me`), per `(client IP, activity slug)` Redis rate limit on
  `POST /api/v1/share/activity/{slug}/click` (10/60s, silently discarding over-limit requests with
  `204`), 30-day cooldown on `PUT /api/v1/users/me/username`, plus Nginx IP-based `limit_req` on
  `/api/v1/auth/` (`120r/m`, `burst=60`) and `/share/` (`60r/m`, `burst=15`)
  (`infra/nginx/gatherx.conf`, PR #96).
- **V2.5–V2.10 (MFA / T-W7.01, recovery UX, OAuth / T-W7.06) — not verified** (deferred past
  tester deployment per `deploy-azure.md` §7).

### V3 Session Management
- **V3.2–V3.5 Cookie flags, CSRF, immediate revocation (INV-30) — verified:**
  - Web session cookies use `__Host-` prefix (`secure=True`, `httponly=True` on access/refresh,
    `samesite="lax"`), paired with `Origin == WEB_ORIGIN` and double-submit signed CSRF token
    (`backend/src/gatherx/core/web_session.py`).
  - Refresh tokens rotate per family; reuse revokes the entire family and disconnects open sockets
    (`test_inv30_refresh_token_reuse_revokes_access_token_and_closes_socket`).
  - Every HTTP route accepting an access token (72 routes) rejects revoked credentials immediately
    with `401 AUTH_REQUIRED` (`test_inv30_every_authenticated_route_rejects_revoked_token`).
  - Password change (`POST /api/v1/auth/change-password`, #105) requires the current password,
    revokes every other session and push device, and invalidates pending reset links; password
    reset (`POST /api/v1/auth/reset-password`) revokes every session and all push devices
    (`test_password_reset_revokes_all_push_devices_and_sessions`).
  - Account deletion (`DELETE /api/v1/users/me`, ADR 0028, #115) requires the current password,
    shares the 5 attempts / 15 minutes `current_password` budget with password change, and ends
    every session, open socket, and push registration immediately (`test_account_deletion.py`,
    `test_inv30.py`).
  - `/ws/me` disconnects on logout/reset/deactivation/deletion via Redis control signal and falls
    back to a 5-second idle DB recheck when the Redis signal is missed
    (`test_inv30_missed_redis_signal_disconnects_socket_on_idle_recheck`).
- **V3.6–V3.7 (session list UI / email change) — not verified** (T-W7.02 remaining scope; current-password re-authentication on password change and account deletion is verified above).

### V4 Access Control
- **V4.1–V4.2 Principle of least privilege & object-level checks — verified (routes + invariants):**
  - Single user type, host ownership checked per activity (ADR 0026); hidden resources return
    consistent `404` responses; non-members never see exact addresses, coordinates, or participants
    (INV-20, covered in `test_activity_read_api.py`, `test_rsvp_page_api.py`, `test_rsvp_transactions.py`).
  - Public URLs use `public_slug` or `username`, never internal UUIDs (INV-21,
    `test_inv21_public_url_helpers_use_public_slug_and_reject_uuids`,
    `test_inv21_public_share_and_profile_routes_use_slug_or_username_never_uuid`).
  - Media files are authorization-checked per request in `profiles/service.py:get_media`.
- **V4.3 (directory listing / admin interfaces) — verified:** No admin web route or SQLAdmin exists
  (ADR 0026); `/docs`, `/docs/oauth2-redirect`, `/redoc`, and `/openapi.json` are disabled when
  `APP_ENV=production` and blocked in Nginx (PR #96).

### V5 Validation, Sanitization and Encoding
- **V5.3.4 SQL injection / f-string SQL review (deferred from T-W0.06) — verified:** AST scan of
  every `text()`, `execute()`, and `exec_driver_sql()` call across `backend/src/gatherx/` confirmed
  only 4 f-strings exist, all in `backend/src/gatherx/outbox/repository.py`, interpolating only
  closed internal enums/column literals while binding all external values as SQL parameters
  (`test_tw705_sql_fstrings_have_no_external_input`).
- **V5.1–V5.5 (full input validation, output encoding across all Web/Mobile views) — not verified**
  (partial: chat plain-text INV-22 and Pydantic schemas exist; full route-by-route XSS/injection
  fuzzing not run here).

### V7 Error Handling and Logging
- **V7.1 Log content & INV-16 redaction — verified:**
  - All 13 `logger.*` calls in `backend/src/gatherx/` emit structured fields (`request_id`,
    `method`, `status_code`, `exception_type`, `error_type`, `operation`, `step`, `event_type`,
    `event_id`) with no tokens, passwords, emails, client IPs, slugs, or locations.
  - `compose.prod.yaml` passes `--no-access-log` to Uvicorn so client IPs and concrete paths are
    not emitted by Uvicorn access logging, while `uvicorn.error` and structlog JSON
    (`request_completed`, `request_failed`) continue logging normally.
  - `OmitAccessQuery` remains installed on `uvicorn.access` and `uvicorn.error` to strip query
    parameters (`?ticket=`, `?latitude=`, `?q=`) in development and WebSocket lifecycle logs
    (`test_access_logging.py`, `test_tw705_access_log_filter_redacts_ws_ticket_and_is_installed`).
  - Nginx `log_format gatherx` logs `$request_method $uri $status $request_time` (no `$args` or
    client IP; verified in PR #96 rehearsal and guarded by
    `test_tw705_production_proxy_and_uvicorn_log_settings`). All container logs rotate at `10m` x
    `3` and are deleted with resource group `rg-gatherx-prod` when the test ends.
- **V7.4 Error handling — verified (code inspection):** `main.py` catches unhandled exceptions and
  returns a generic `500 INTERNAL_ERROR` envelope with `request_id` and no stack trace.
- **V7.2–V7.3 (centralized log integrity / SIEM) — not verified** (single-VM short-term test).

### V8 Data Protection
- **V8.1–V8.3 Sensitive data handling — partially verified:**
  - Monetary values stored as non-negative integer minor units (INV-18,
    `test_inv18_money_columns_and_schemas_use_non_negative_integer_minor_units`).
  - No external network calls occur inside DB transactions (INV-06,
    `test_inv06_no_integration_calls_inside_database_transactions`,
    `test_inv06_external_mail_and_push_run_outside_database_transaction`).
  - Critical activity notifications cannot be suppressed by email opt-out or chat mute, and every
    delivery attempt is logged (INV-24 & INV-25,
    `test_inv24_critical_notification_rules_are_never_optional`,
    `test_inv25_notification_module_never_reads_chat_mute_state`,
    `test_inv24_and_inv25_critical_notifications_ignore_opt_out_and_chat_mute`).
  - Backup encryption / offsite key rotation — **not verified** (short-term throwaway test data,
    no long-term backups per `deploy-azure.md` §4 & §10).

### V9 Communication
- **V9.1–V9.2 Client & server TLS — partially verified:**
  - Nginx enforces TLS 1.2/1.3 with Cloudflare Origin Certificate and `Full (strict)` (PR #96);
    live Cloudflare edge behavior is **not verified** until server cutover.
  - Backend SMTP enforces verified STARTTLS (`ssl.create_default_context()`) before login in
    production (PR #96, verified locally against STARTTLS-requiring Mailpit).

### V12 Files and Resources
- **V12.1–V12.5 Image upload hardening — verified (code + existing INV-23 tests):**
  - `backend/src/gatherx/modules/media/images.py` enforces byte, edge, and pixel limits, restricts
    decoding to JPEG/PNG/WEBP, strips EXIF, and re-encodes to WEBP.
  - `/media/` responses include `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-cache`,
    and `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`.

### V14 Configuration
- **V14.2 Dependency audit — verified with open findings:**
  - Python: `uvx --from pip-audit==2.10.1 pip-audit` on exported `backend/uv.lock` (both prod-only
    and full dev dependencies) — 1 finding (`pillow 13.0.0` `CVE-2026-137940`, no fix version yet,
    not reachable; see Open Findings).
  - Node/pnpm: `pnpm audit --audit-level=high` and `pnpm audit --json` — 3 high + 10 moderate in
    `frontend/mobile` only; 0 in `frontend/web` and `frontend/shared` (see Open Findings).
  - Repeated on 2026-12-30, `pnpm audit --prod`: 16 high, 20 moderate and 7 low, again only in
    `frontend/mobile`; 0 in `frontend/web` and `frontend/shared`. New since the first run is mainly
    `node-forge` through `@expo/cli`, a tool on the developer's computer that is not in the APK.
- **V14.4 HTTP security headers & CSP — verified:**
  - Verified in PR #96 local rehearsal (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
    `Referrer-Policy: no-referrer`, single production CSP without `unsafe-inline`/`unsafe-eval`,
    `server_tokens off`) and in `frontend/web/e2e/production-csp.ts`.
- **V14.1, V14.3, V14.5 (build pipeline integrity, CORS edge cases, HTTP request smuggling) — not
  verified.**

### V6 (Cryptography), V10 (Malicious Code), V11 (Business Logic), V13 (API / GraphQL / SOAP)
- **V6, V10, V11, V13 — not verified** as formal ASVS chapters (individual GatherX invariants
  INV-01–INV-30 are tested in `tests/backend/`).
