# T-W1.05 Email verification ExecPlan

Status: approved by the owner on 2026-12-11 with the changes under "Owner decisions".

## Goal and baseline

Deliver registration verification, resend, password recovery, and email gates on activity
creation and joining. Follow the [roadmap](web-roadmap.md#w1-foundation-and-auth-15-weeks),
system design v3.1 §§6.1, 8–10 and 15.1, Web architecture §§2, 4, 7 and 8, the
[Login sample](../design/refs/sample/LAYOUT.md#pages), and the [UI spec](../design/ui-spec.md).
Reuse the auth and users services, existing Web cookie/CSRF helpers, Android bearer flow,
transactional outbox dispatcher, and current Web auth layout. Alembic currently ends at
`0011_schedule_version`. Compose and GitHub Actions currently provide PostgreSQL and Redis,
without Mailpit.

## Acceptance and proposed commits

| Commit | Roadmap acceptance and implementation | Validation |
|---|---|---|
| 1. `feat(auth): add email verification storage` | Add the next Alembic revision for nullable `users.email_verified_at` and §6.1 `email_tokens` with user FK, purpose and unique hash. Backfill all existing users to their `created_at`; subsequent registrations start unverified. Keep verification state in the users service and token lifecycle in auth. Update migration metadata as needed. | Upgrade empty PostgreSQL to head and upgrade a disposable database from 0011 with a pre-existing user. Verify backfill, new-user NULL, and constraints. |
| 2. `feat(auth): queue verification and recovery email` | Add `integrations/smtp.py` with Python `smtplib` and `EmailMessage`. Write token and outbox event atomically. Reuse leases/backoff and dispatch from Docker worker/Beat after commit. Use a stable event key per token and purpose. Keep raw tokens and rendered links out of persisted payloads and logs. | Assert transaction rollback creates no mail; test retries, expired or already-used messages, and the SMTP adapter against a fake sink. With explicit Mailpit configuration, prove messages reach only the capture service. |
| 3. `feat(auth): expose email verification and recovery endpoints` | Registration queues a verification email for the new account. Add POST `verify-email`, `resend-verification`, `forgot-password` and `reset-password` under `/api/v1/auth`. Use 24 h verification and 1 h reset tokens. Consume tokens once, atomically with the user update. Reuse Redis throttling and return the same accepted response on recovery/resend regardless of account existence or eligibility. Reuse password policy and password hashing. On reset, revoke existing refresh-token families in the same transaction. Regenerate OpenAPI and the TypeScript client with the existing generator. | Test known/unknown account responses, throttling, wrong purpose, expired and replayed tokens, simultaneous token use, password reset and refresh revocation, browser CSRF/Origin, and existing bearer registration/login/refresh/logout. Regenerate twice and confirm the second run leaves no diff. |
| 4. `feat(auth): require verified email to create or join activities` | Add a reusable users-service check and call it inside the existing create and RSVP join transactions. Return HTTP 403 with `EMAIL_NOT_VERIFIED` and the standard envelope. Preserve the existing organiser check and other activity/RSVP rules for this task. Gate the join operation before it can confirm or waitlist a new RSVP. Keep read, sign-in and recovery paths available. | Prove old backfilled accounts keep working, unverified users receive the intended error without activity/RSVP/outbox side effects, and verification allows the existing flow subject to its other permissions. Test both bearer and cookie clients under the approved gate policy. |
| 5. `feat(web): add email verification and recovery screens` | Extend the auth feature and router using the generated client. Reuse the Login sample's responsive form and brand layout. Add the three locales and the route/state behavior below. | Run Web lint, typecheck, Vitest, build, and Playwright with axe. Cover 375, 768 and 1440 px, light and dark, keyboard focus, loading/errors, recovery and resend, and all locale keys. |
| 6. `test(auth): verify mail delivery in local development and CI` | Pending approval for infrastructure edits. Add local Mailpit capture and a CI Mailpit-backed smoke path. Document the existing fake SMTP path for standard tests and how to exercise the real adapter against Mailpit. | Run complete signup → captured email → verification → authorised action, and forgot → captured email → reset → login. Prove only the sink receives test mail and no relay is set. Run the full repo checks and record results. |

Keep each commit independently checkable. Split a commit further if necessary to keep review
diffs focused. Use the repository commit format without a `Co-Authored-By` trailer.

## Compatibility and T-W3.01 handoff

- Keep the Android app untouched. Preserve bearer credential bodies, response shapes, token
  lifetimes and normal login/refresh/logout for verified and unverified accounts. Web cookies,
  CSRF and Origin verification remain in use. Password reset deliberately invalidates existing
  refresh sessions. Current stateless access tokens expire at the existing TTL.
- Proposed gate policy: enforce verification for both clients on create and new RSVP join.
  Existing Android accounts are backfilled and can continue. A new Android user can still log
  in as before and follow the mail link in a browser, but the frozen app will not have a new
  verification prompt. Confirm this cross-client behavior before implementing the gate.
- T-W3.01 can reuse the gate directly when it removes the organiser-role requirement from
  create under D-12. Keep the verified-email check, remove the legacy role check within
  T-W3.01, and prove that a verified participant can create, an unverified participant receives
  `EMAIL_NOT_VERIFIED`, and non-hosts still cannot manage the activity. No second verification
  implementation or migration is needed.

## Mail and token handling

- Local development: with an approved Mailpit container, publish SMTP 1025 and the inbox UI
  8025 on loopback only. A Docker worker uses the internal Mailpit service name. With Mailpit
  unavailable, use the test fake and leave live delivery disabled. Add no external relay or
  provider credentials. Run worker and Beat in Docker or invoke the existing dispatcher from
  an integration smoke test.
- CI: use a fake transport for normal tests. The proposed delivery smoke uses an ephemeral
  Mailpit service and synthetic addresses, retrieves the message through Mailpit's local HTTP
  API, and follows the local link. Keep the existing mocked Web E2E job. Do not upload messages,
  tokens, or secret-bearing traces. Configure the test transport only for the capture sink.
- Generate links from the configured Web origin. Proposed delivery design: derive a
  purpose-bound token from a random token ID with a dedicated HMAC key, persist only the token
  hash, and put only the token ID and event metadata in the outbox. The worker reads current
  token/account state and reconstructs the link only at send time. Use URL fragments for
  verify/reset secrets, immediately remove them from the address bar, and submit via POST.
  A verification link opening the page alone does not consume it.
- SMTP can accept a message just before a worker loses its acknowledgement. Reuse outbox
  idempotency and a stable Message-ID; do not assume SMTP provides exactly-once delivery.
  Keep links single-use even if a retry delivers a duplicate.
- Dependencies: no new package proposed. Reuse standard-library SMTP/mail/crypto, existing
  FastAPI/SQLAlchemy/Redis/Celery, and Web architecture §2 libraries already installed. The
  Mailpit container is a planned local/CI service, with image and config changes subject to
  approval.

## Web routes, layout and draft copy

- `/login` keeps the desktop brand panel, form and existing download treatment; on phones the
  form comes first. Put the underlined recovery link by the password field. Add a neutral
  verification notice after signup with a resend action. Keep the bottom bar's five items.
- `/signup` reuses the existing registration form in the same auth layout. `/verify-email`
  offers a clear confirmation action for a link, a resend form for a missing or expired link,
  and a sign-in link after success. Route `EMAIL_NOT_VERIFIED` to verification where the
  create/join UI exists, preserving only a validated same-site return path.
- `/forgot-password` uses an email field and generic acknowledgement.
  `/reset-password` uses the existing password requirements and a confirmation field,
  displays unusable-link recovery and returns to sign-in after success. Use existing tokens,
  pill buttons, label/input primitives, focus styles and accessible status/alert feedback.
- Put all titles, labels, actions, validation states and notices in `frontend/shared/i18n`
  for `en`, `zh-CN` and `ms`, reusing existing translations where possible.

| State or action | English | 简体中文 | Bahasa Melayu |
|---|---|---|---|
| Verify | Verify your email | 验证邮箱 | Sahkan e-mel anda |
| Create/join gate | Verify your email to create or join an activity. | 请先验证邮箱，再创建或加入活动。 | Sahkan e-mel anda untuk mencipta atau menyertai aktiviti. |
| Resend | Resend verification email | 重发验证邮件 | Hantar semula e-mel pengesahan |
| Generic verification notice | If this email needs verification, we will send a link. | 如果该邮箱需要验证，我们会发送验证链接。 | Jika e-mel ini perlu disahkan, kami akan menghantar pautan. |
| Verification success | Email verified. | 邮箱已验证。 | E-mel telah disahkan. |
| Unusable link | This link is invalid, expired, or already used. Request a new one. | 此链接无效、已过期或已使用。请重新申请。 | Pautan ini tidak sah, telah tamat tempoh atau sudah digunakan. Minta pautan baharu. |
| Recovery | Forgot password? | 忘记密码？ | Lupa kata laluan? |
| Recovery action | Send reset link | 发送重置链接 | Hantar pautan tetapan semula |
| Generic recovery notice | If an account matches that email, we will send a reset link. | 如果该邮箱对应一个账号，我们会发送重置链接。 | Jika ada akaun yang sepadan dengan e-mel itu, kami akan menghantar pautan tetapan semula. |
| Reset heading | Reset your password | 重置密码 | Tetapkan semula kata laluan |
| Confirmation | Confirm new password | 确认新密码 | Sahkan kata laluan baharu |
| Password mismatch | The passwords do not match. | 两次输入的密码不一致。 | Kata laluan tidak sepadan. |
| Reset success | Password reset. Sign in again. | 密码已重置，请重新登录。 | Kata laluan telah ditetapkan semula. Log masuk semula. |

## Owner decisions (2026-12-11)

1. Gate **create only**, not join. Unverified accounts (Android included) still sign in and join.
   system_design §15.1 and §17 and the roadmap ask for a join gate too: reported to the owner,
   not built (PLAN.md Known issues).
2. `GET /users/me` gains `email_verified` (bool, additive). The Web shows a verification banner
   with resend after sign-in, driven by that field, not by a 403 on create.
3. Mailpit approved in `compose.yaml` and the CI workflow: capture only, no outgoing relay.
4. import-linter moves out of this task to **T-W1.10** (right after T-W1.05), as a backend dev
   dependency. Contracts: at least the §5.3 directions and ADR 0011 "badges imports no
   experiment, prediction, recommend".
5. Exclusions and their owners: username login -> T-W1.06; immediate access-token revocation ->
   T-W7.02; change email and password in settings -> T-W7.02; production SMTP -> T-W8.06
   (compare free options then).
6. Tests must prove: tokens stored only as hashes; verify and reset links each expire (24 h, 1 h);
   forgot-password answers the same whether or not the email exists; reset revokes every
   refresh session.

## Decision log

- 2026-12-11 (after close): the owner added the join gate as §15.1 and the roadmap ask:
  `POST /activities/{id}/rsvps` answers 403 `EMAIL_NOT_VERIFIED` for an unverified account
  (decision 1 above is superseded). No web UI until the W3 RSVP button.

- 2026-12-11: the email-link key is derived from `JWT_SECRET` by HMAC with a fixed label
  (domain separation), so no new secret is needed. Rotating `JWT_SECRET` invalidates unsent and
  unused links, which only means requesting a new one.
- 2026-12-11: an unusable verify or reset token answers `422 VALIDATION_FAILED` (no new error
  code outside §9.2). The Web validates the password with the same rule before submitting.
- 2026-12-11: issuing a token of a purpose supersedes the user's older unused ones (they expire
  now); consuming one also expires the others of that purpose.
- 2026-12-11: `email.send` outbox events go to the delivery drain (notifications queue) with
  `notification.send`, so slow SMTP never delays activity events.

## Progress

- [x] Reviewed design, current auth, mail infrastructure, and Login sample.
- [x] Drafted implementation, checks, and approval questions.
- [x] Owner approved the plan and resolved scope questions (2026-12-11).
- [x] Implemented and verified the approved milestones (2026-12-11).

## Validation (2026-12-11)

| Commit | Checks |
|---|---|
| 8cbb53e storage | Migration 0012 on an empty DB and from 0011 with a user (backfill, NULL for new users, constraints, round trip); 149 backend tests |
| a940fe6 queue email | Hash-only storage, 24 h and 1 h lifetimes, rollback sends nothing, retry with backoff, superseded/used/expired/verified tokens send nothing; SMTP adapter unit test; 159 tests |
| ee8f7aa endpoints | Verify once, unverified sign-in still works, identical forgot/resend answers (unknown, disabled, case), reset revokes every refresh session, wrong purpose, newest link only, rate limits, CSRF and Origin, concurrent reset succeeds once; client regenerated twice with no diff; 170 tests |
| b1b9afc create gate | `EMAIL_NOT_VERIFIED` for bearer and cookie clients with no activity, venue or outbox write; verified organisers unaffected; verifying unlocks create; unverified participant joins; `email_verified` on `GET /users/me`; 173 tests |
| 87f74c3 web | Banner and recovery pages: 312 Vitest, Playwright axe at 375/768/1440 light and dark, keyboard paths; build 196 kB gzip initial JS |
| 960f983 Mailpit | Smoke test through the real SMTP adapter into Mailpit (relay disabled, version check off); 174 tests with `GATHERX_REQUIRE_INTEGRATION=1` |

Screenshots per commit in `frontend/web/screenshots/<hash>/` (git-ignored).

