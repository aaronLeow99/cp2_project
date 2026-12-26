# ADR 0018: Activity share links and RSVP attribution

- Status: Accepted (owner, T-W3.05). Note (D-45, owner 2026-12-26): the research consent flow
  (T-W8.08) and research exports will not be built; share links, click counts and optional
  join-source handling stay untouched for now.
- Extends ADR 0014 (recommendation attribution) and ADR 0017 (activity invitations)

## Activity links

`/share/activity/{slug}` serves one HTML representation to browsers and crawlers.
Published public and unlisted activities get named Open Graph cards. Invite-only, missing,
cancelled and ended activities all get the same generic GatherX card with HTTP 200. Unlisted
and generic cards carry `noindex`. The API preview returns 404 for the generic case, even
for authenticated hosts. Both responses disable caching and referrer disclosure.

The browser hands off to `/a/{slug}?preview=share` and retains a valid invitation fragment
during that handoff. The public preview projects title, category, time, area name, fee,
occupancy and capacity. Addresses, coordinates including area centres, payment notes,
participant identities, chat and cancellation reasons are outside the allowlist for preview
and Open Graph. T-W5.04 inherits the redaction rules and tests for iCalendar. The invitation
preview after authentication follows ADR 0017. New invitation links use
`/share/activity/{slug}#invite=<token>`; direct `/a/{slug}#invite=<token>` links continue working.

Vite proxies `/share/` in development. T-W8.06 owns Nginx routing and a real share preview
check. Category images are static branded artwork, with a generic fallback.

## Clicks and RSVP attribution

Share links contain a slug by default. Browser execution of the handoff asynchronously counts
one entry per navigation for public and unlisted activities. The share module upserts one UTC
day bucket per activity and explicit active-account ref, or the nil UUID for anonymous and
invalid refs. Migration 0024 stores the type, target, ref, date and count. It captures neither
IP address nor User-Agent.

The Web marks joins from the share path with `source=share_link` across auth and onboarding.
With active research consent, a valid impression is stored only for `for_you` and only if it
belongs to the same account and activity. `explore`, `search`, `share_link` and `other` keep
their source and a null impression. A missing source stays null with a null impression.
Without consent both fields stay null. Dropping a well-formed unused impression preserves
the RSVP. The offline inference policy remains in ADR 0014.
