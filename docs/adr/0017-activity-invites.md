# ADR 0017: Activity visibility and invitations

Status: accepted for T-W3.04.

- Draft visibility is editable. Published visibility may only widen from invite-only
  to unlisted to public. Restricted activities stay out of discovery while restricted.
  Persist the one-time widening to public in the activity. Matching recommendation
  snapshots refresh on the next request, including when the previous snapshot was empty.
- Resolve UUID and slug through the same authorization. Invisible activities return
  the same 404 as missing activities. Current participants and past activity access
  follow the T-W3.04 matrix. Invitations do not provide precise venue access.
- Hosts manage invitations. An authenticated preview checks the secret without
  consuming it. The first successful RSVP per invite and account consumes one use.
  The counter and redemption record commit with the RSVP.
- Use a fragment in new links so the invite secret does not travel in URL queries,
  proxy logs or referrers. The browser sends it in an authenticated request body.
  Before sign-in, retain it only in the originating tab for at most one hour. On
  preview success bind it to the account. Retain it in that tab until RSVP success,
  sign-out, an account change or the original one-hour deadline.
