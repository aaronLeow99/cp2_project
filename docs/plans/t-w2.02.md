# T-W2.02 For You ranking

**Plan approved by the owner, 2026-12-11 (answers below).** The scope comes from the Web roadmap T-W2.02 and system design §§6.5, 9.3 and 11.2. This milestone delivers backend contracts and RQ1 instrumentation. The For You cards and browser event producers belong to T-W2.03. Explore and search do not generate recommendation impressions.

## Starting point

Reuse onboarding interests and home area through the users service, the activities service's published/future filters and INV-20 projection, and the existing authenticated session. The new recommend module consumes public service interfaces. Update the module dependency contract when introducing it. The current migration head is 0014. Existing Python, PostgreSQL, Alembic, pytest and generated-client tooling suffice.

## Proposed commits and acceptance

1. **Category preferences.** Add the next migration for `user_category_prefs(user_id, category_id, position)` with FKs, unique user/category and user/position. Seed defaults for existing and newly onboarded users from their interests. Expose authenticated `PUT /api/v1/users/me/category-prefs` as an atomic, ordered replacement. Serialize concurrent replacements on the user row. Validate distinct active catalogue IDs and return the stored order. Preserve explicit edits when interests change. Confirm the limit and default order below. Test empty-database upgrade, existing users, repeat PUTs, invalid IDs, duplicates and concurrent writes.
2. **Ranker and serving.** Add a pure, deterministic `Ranker` interface accepting a point-in-time user context, eligible candidates and K, returning ordered IDs and scores. The recommend service selects v0 directly. Filter to pinned categories and the user's home area, then sort by future start time ascending and UUID as a stable tie-breaker. Serve at most 10. Use published activities now and add the public visibility predicate when the column lands in T-W3.01. Return an empty list for missing area, pins or matches. Preserve INV-20 for every returned card. Add `GET /api/v1/recommendations` with request and impression identifiers. No experiment reads or assignments, model dependencies, randomisation or fallback to another region. Test ties, K, eligibility, limited views, empty input and deterministic replay.
3. **Impressions and events.** In the serving transaction, record the request and the ordered impressions before returning the response. Add authenticated batch `POST /api/v1/recommendations/events` for views and clicks. Validate ownership against stored request/impression IDs, accept a known event type and UTC timestamp, reject impossible timestamps, and retain the earliest valid observation per type on retries or reordered batches. A click can arrive without a qualifying view. Never synthesize a view from a click. Regenerate OpenAPI and the shared client. Test failures midway, cross-user and wrong-request events, duplicates, out-of-order delivery and concurrent updates.
4. **RQ1 verification.** Build deterministic integration fixtures with multiple recommendations of the same activity, varied positions, served-only rows, views and clicks. Prove that the logged ordering and denominators reproduce expected metrics by hand. Run backend tests with real PostgreSQL, import contracts, lint, mobile and web typechecks, generated-client drift and CI. Update PLAN.md with actual results.

## What gets recorded

| Record | Fields and meaning |
|---|---|
| Request | Internal ID, correlation `request_id`, authenticated `user_id`, `generated_at` in UTC as the ranking cutoff, immutable `ranker_version` and `config_version`, eligible `candidate_count` before truncation. Record empty requests. Leave `experiment_assignment_id` NULL. |
| Served impression | Impression ID, request FK, activity ID, one-based position, relevance and final score, `served_at`, nullable `viewed_at`, `clicked_at`, `joined_at`; unique request/activity. Leave `interleave_team` NULL. For chronological v0 define both scores as negative start-time Unix seconds, with the UUID tie-break documented in the versioned config. |
| View or click | Batch item identifies the originating impression and event type, with the observed UTC time. Resolve user, activity, displayed position, request and versions from the stored impression. A view means at least 50% visible for at least one second. A click means activation of the served card. Preserve served-only rows and independent timestamps. |
| Join outcome | Reserved `joined_at` is a server-side outcome. §11.2 attributes a successful RSVP within 24 h to the most recent preceding impression for that user/activity. Use a deterministic tie-break and record once. The client cannot submit joins as clicks or views. Confirm when to wire the RSVP outcome below. |

## Offline evaluation and limits

Group by request and order by stored position. Use served, visible and clicked denominators separately. Evaluate clicks or attributable joins at a fixed observation horizon, excluding recent requests whose window is still open. Split chronologically by ranking cutoff, fit only on earlier data, respect research-consent and withdrawal rules on export, and keep identifiers pseudonymous in research extracts. A missing click on an unseen result is not a negative preference label.

Report viewed-impression CTR as distinct viewed impressions with a click divided by distinct viewed impressions. Report clicks without a view separately. For a replay fixture, use historical clicks or 24-hour attributable joins as explicitly named relevance labels for Precision@K and NDCG@K, and compute category coverage from the catalogue at the cutoff. Reference the split dates, attribution rule, feature schema, config hash and code revision with each result. Compare versions on the same eligible requests, with the same K and label window.

The §6.5 records recover the displayed ordering and later outcomes. Candidate count alone cannot reproduce a different ranker on all eligible activities. For playback of alternative policies, propose an immutable, request-linked snapshot of ordered pins, home area, candidate IDs, category, area, start time and the exact feature values used at the cutoff, including candidates below rank 10. Reference a versioned config and feature schema. Verify replay still matches after a user edits pins or a host reschedules an activity. Limit retrospective comparisons to supported signals and exposure; deterministic v0 supplies no random exposure probabilities for unserved items. Evaluate causal effectiveness later under the approved research protocol.

## Decisions requested

- Onboarding permits up to five interests, while Explore specifies three pins. Proposed default: up to three by stable catalogue order, then category ID. Allow one to three explicit pins; if zero must persist, distinguish it from an uninitialised default.
- Approve the additional point-in-time candidate snapshot beyond §6.5, including its retention/withdrawal handling, or restrict this release's offline guarantee to replay and evaluation of served lists. New persisted research fields need a design decision first.
- Approve connecting the existing RSVP success flow to the 24-hour attribution in this task, or schedule that hook with T-W3.02. Keep the API's view/click contract in T-W2.02 either way.

## Owner answers (2026-12-11)

1. **Default pins.** The first 3 onboarding interests, pilot categories (`is_pilot`) first, then
   catalogue order (`sort_order`, then code). A user may save 1 to 3 explicit pins. The default is
   derived when the user has no explicit pins, so it follows later interest edits; explicit pins
   are stored and never overwritten by interest changes.
2. **Candidate and feature snapshots: approved (ADR 0014).** Every request stores all eligible
   candidates up to 200 (in v0 order; the total is kept in `candidate_count`), each with the
   feature values read in the serving transaction (INV-10), its v0 score and rank, plus
   `ranker_version`, the config hash and `feature_schema`. Research consent withdrawal deletes
   the user's recommendation rows; exports are pseudonymised (§15.4, T-W8.05).
3. **No randomised exposure now.** RQ1 evaluation (§14.1: offline replay plus team-draft
   interleaving, P1) and the exposure options are below, for the owner and the supervisor.
4. **No runtime join attribution.** `recommend` does not observe RSVPs and `joined_at` is dropped
   from §6.5. W8 attributes joins offline from timestamps. T-W3.02 adds an optional RSVP `source`.

## RQ1 evaluation and deterministic v0

§14.1 plans both offline replay and team-draft interleaving (P1); §11.3 lists Precision@K,
NDCG@K, diversity, coverage, join-through rate and the interleaving win rate.

- **Offline replay is biased under a deterministic v0.** Clicks and attributed joins exist only
  for the 10 served items, in v0 order. An unserved candidate had display probability 0, so its
  missing label is unknown, not negative, and no inverse-propensity estimate is possible. A ranker
  that agrees with v0 looks better than one that surfaces unshown items (exposure bias), and
  positions 1 to 3 collect more clicks regardless of relevance (position bias).
- **Interleaving is unaffected.** Team-draft interleaving randomises by design and logs
  `interleave_team`; it needs both rankers live and is P1.
- **Options (not implemented; owner and supervisor decide):**
  - (a) Accept the bias: interleaving is the primary RQ1 evidence, offline replay is reported
    as secondary, restricted to served lists, with the bias stated.
  - (b) Light position randomisation: shuffle a few positions within the top K (for example
    swap adjacent pairs with probability p), logging each item's display probability.
  - (c) Epsilon exploration: with small probability show one random eligible candidate at a
    random slot, logging its propensity; enables IPS / SNIPS replay.
  - (d) RandTop-K on a small share of requests, to estimate position bias.
  - (e) Use labels independent of For You exposure: joins with `source` = explore, search or
    share link (T-W3.02), noting those surfaces are also ordered by start time.
  Any of (b) to (d) adds a logged propensity column (additive) and must be frozen before the pilot
  (§14.5).

## Decision and progress log

- [x] Owner moved category preferences and their PUT endpoint into T-W2.02 and approved v0 ranking without experiment access.
- [x] Inspected existing users/activities services and the §6.5/§11.2 contracts; drafted this plan.
- [x] Owner approved the plan with the answers above; ADR 0014, system_design 3.4, D-19.
- [x] Implemented: 0015 category prefs and `PUT /users/me/category-prefs`; `ml/recommend` Ranker
  and chronological v0; 0016 requests, candidates (up to 200, point-in-time features) and
  impressions; `GET /recommendations`; `POST /recommendations/events`; research consent
  withdrawal hook; RQ1 replay and metric fixtures. Errors for bad event batches reuse
  `VALIDATION_FAILED` (no new code). Backend 266 tests, 6 import contracts (a deliberate
  rsvp -> recommend import broke `module-layers`), web 340, e2e 60, initial JS 189.67 kB.
