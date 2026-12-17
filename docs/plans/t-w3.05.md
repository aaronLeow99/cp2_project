# T-W3.05 Activity sharing

Base: main `f45cb10` (PR #19). Branch: `web/t-w3.05`.

## Approved decisions

- Available public and unlisted events have a named preview and Open Graph card.
  Missing, invite-only, cancelled and ended events all have the generic GatherX card
  (HTML 200, preview API 404). Unlisted and generic cards carry noindex.
- Generated links contain no referrer. The browser counts a share entry in the nil UUID
  bucket unless an explicit ref resolves to an active account.
- `/share/activity/{slug}` is the Open Graph URL. All clients get the same HTML.
  The static browser handoff opens the SPA and preserves an invitation fragment.
  Vite proxies the renderer locally. T-W8.06 owns the production proxy and live preview check.
- T-W5.04 owns iCalendar generation and inherits the same privacy whitelist and tests.

## Implementation and validation

1. Localize the RSVP 404 on the join action. Keep the detail lookup and API status.
   Test the toast when the detail refetch also returns 404.
2. Keep invite tokens in tab storage after preview. Bind to the previewing account and
   clear after RSVP success, sign-out, account change or an hour from first capture.
   Test refresh, a failed join followed by a retry, cross-tab sign-out and expiry.
3. Add a read projection for title, category, time, area, fee and capacity and an
   anonymous preview API. Verify preview and Open Graph omit addresses, venue and area
   coordinates, payment instructions, participant identities, chat and cancellation
   reasons. Cover HTML escaping, canonical URLs and exact generic responses.
4. Add migration 0024 for anonymous daily share counts and explicit active referrers.
   Verify concurrent increments, ignored hidden targets and aggregate storage
   without IP addresses or User-Agent. Test upgrade and downgrade.
5. Add the dialog and public preview, including signup, login and onboarding return.
   Tag joins with `share_link` from the explicit share entry. A matching `for_you`
   impression is optional with research consent. Other sources retain a null impression,
   legacy omission stays null, and missing consent leaves both fields null. Cover mismatches
   and legacy payloads in PostgreSQL integration tests.
6. Check the Web, backend, migrations, generated client and bundle. Capture the share dialog,
   three preview modes, registration, returned activity and RSVP at 375, 768 and 1440 px
   in light and dark. Run axe and the browser handoff through Vite.

## Checklist

- [x] Record owner decisions and complete the two separate fixes.
- [x] Implement Open Graph, preview, aggregation and join attribution.
- [x] Update architecture and the W5.04 and W8.06 acceptance criteria.
- [x] Pass backend and Web unit checks, build under the gzip budget and capture the review matrix.
- [ ] Owner review and merge after CI.
