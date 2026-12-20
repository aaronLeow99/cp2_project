# Route and locale translation loading

## Goal

Recover initial JavaScript headroom before T-W6.04. Preserve typed translation keys,
the three supported locales, server-owned account preferences and the existing CSP.

## Context and decisions

- Baseline: main after PR #49, 241.05 kB gzip. The 250 kB hard limit and W6 reporting remain.
  The owner moved this split ahead of T-W6.04 and asked for a reporting reminder above 225 kB.
- Bootstrap with one locale's `common`, `nav`, `errors` and `auth` text. Load additional
  namespaces for the matched route and mounted overlays. Keep JSON and `review.json` canonical.
- Disable English fallback. Missing keys log an error in development and fail tests.
- The saved account locale wins on signed-in screens. Wait for resources before displaying
  route content or committing a locale change. Keep the current UI during a language switch.

## Milestones and verification

- [x] Separate runtime metadata, typed resources and test resources. Check key parity,
  interpolation, review entries, loader coverage and missing-key behavior.
- [x] Wire bootstrap, route and overlay loading and display settings. Test direct routes,
  session transitions, failed loads, failed settings saves and overlapping locale changes.
- [x] Verify production CSP and cold slow-network journeys. Capture Chinese and Malay screenshots
  and measure the static entry, public packs and cold direct login and signed-in home JS.
- [ ] Update PLAN.md, open the PR and verify green CI before resuming the W6 roadmap.

## Production measurement

The static entry is 209.66 kB gzip, down 31.39 kB from PR #49's measured bytes. The
Playwright measurement counts each script whose response completed by the first usable DOM,
including theme initialization and any background scripts delivered by that point. The test
delays each script by 180 ms plus its transfer time at 200 kB/s. These local Chromium readings
show one cold load per locale. The arrival time of background scripts can move the home total.

| Locale | Public pack | Direct login | Direct signed-in home |
| --- | ---: | ---: | ---: |
| en | 2.47 kB | 274.79 kB | 230.10 kB |
| zh-CN | 3.03 kB | 275.42 kB | 231.12 kB |
| ms | 2.63 kB | 274.98 kB | 230.43 kB |

The 225 kB reporting threshold applies only to the static entry. Login also loads the shared
form and validation chunks. The signed-in home waits for the account preference before
requesting the public pack, even when the browser prefers English and has no saved cache.

The Chinese and Malay slow-network screenshots use a synthetic signed-in account. Local copies
are in the git-ignored `frontend/web/screenshots/i18n-split/slow-home-zh-CN.png` and
`frontend/web/screenshots/i18n-split/slow-home-ms.png`. A DOM observer checks for untranslated
keys and English fallback during the load sequence.
