# ADR 0014: Recommendation candidate snapshots and offline attribution

- Status: Accepted 2026-12-11 (owner). Superseded in part by ADR 0027 (2026-12-24): the home area
  in the candidate rule and the request context, and decision 4's open question (there is no
  randomised exposure). Superseded in part by D-45 (owner, 2026-12-26): the formal online
  experiment module, research consent flow (T-W8.08) and T-W8.05 research exports will not be
  built; existing snapshot and consent-withdrawal code remains untouched for now.
- Changes: `system_design.md` 3.3 -> 3.4 (applied in place: §5.3, §6.5, §11.2, §15.4),
  `web-roadmap.md` (T-W2.02, T-W3.02, T-W8.05).

## Context

RQ1 compares the chronological baseline with the weighted + MMR ranker by offline replay and,
later, team-draft interleaving (§14.1). §6.5 recorded only the served top-K and a candidate
count. That is enough to recompute metrics for the lists that were shown, but not to run another
ranker on the same requests: the candidates below rank K and the feature values the ranker saw
are lost. Rebuilding them later from the live tables breaks INV-10, because activities are
rescheduled, seats fill and users edit their pinned categories.

§6.5 also had `recommendation_impressions.joined_at`, filled at runtime when an RSVP succeeds.
That needs the `recommend` module to observe RSVP writes, which couples the booking path to the
experiment instrumentation.

## Decision

1. **Candidate snapshot.** Each `GET /recommendations` stores, in the serving transaction:
   - the request: `ranker_version`, `config_hash` (SHA-256 of the canonical JSON ranker config),
     `feature_schema`, the total eligible `candidate_count` and a `context` snapshot (ordered pins
     and their source, home area, interests with self-rated skill);
   - every eligible candidate, up to 200 by the serving ranker's order, with its rank, its score
     and the feature values read at `generated_at`. When more than 200 are eligible, the rest are
     dropped and `candidate_count` keeps the total;
   - the served top-K as impressions, as before.

   Empty requests (no home area, no pins or no match) are recorded too.
2. **No runtime attribution.** `recommend` does not listen to RSVPs and `joined_at` is removed
   from `recommendation_impressions`. The W8 analysis pipeline attributes a join offline from
   timestamps: an RSVP within 24 h after the latest preceding impression of that activity for that
   user. RSVPs already carry `queued_at`, `confirmed_at` and history timestamps. T-W3.02 adds an
   optional `source` (`for_you`, `explore`, `search`, `share_link`, `other`) to the join request,
   stored with the RSVP, so attribution can tell the surfaces apart.
3. **Research data handling.** Recommendation requests, candidates and impressions are research
   data:
   - withdrawing research consent deletes all of the user's recommendation rows in the same
     transaction as the withdrawal;
   - research exports (T-W8.05) include only users with active research consent, replace user ids
     with per-export pseudonyms and drop the correlation `request_id`.
4. **No randomised exposure yet.** v0 is fully deterministic. Whether to add position
   randomisation or exploration with logged display probabilities is decided with the supervisor
   before the pilot freeze (§14.5); the schema can carry a propensity column later as an additive
   change.

## Consequences

- An alternative ranker can be replayed on the stored candidates and features of each request.
  The candidate set is the serving ranker's eligibility: v0 keeps pinned categories in the home
  area, so a later ranker with a wider candidate rule (§11.1 radius, all categories) can be
  replayed only on that subset.
- Up to 200 candidate rows per request. Storage grows with traffic, so the For You client should not
  refetch on window focus (noted in PLAN.md for T-W2.03).
- The ranker config is code (pure, versioned in `ml/recommend`); a changed config yields a new
  hash, so results always name the exact config.
- Joins are measured from timestamps, so a join that was really driven by another surface can
  still fall inside the 24 h window. `source` from T-W3.02 lets the analysis separate them.

## Amendment (2026-12-17, T-W3.02, owner approval)

- `source` and the For You `impression_id` are stored on the join's `rsvp_status_history` row, not
  on `rsvps`: a re-join reuses the RSVP row and would overwrite the first join's source.
- Both are stored only with active research consent (O1), and `impression_id` only when it was
  served to that user for that activity; otherwise it is null and the join still succeeds.
  Withdrawing research consent clears both, and deleting an impression unlinks it
  (`ON DELETE SET NULL`).
- The client passes the source as history state, never in the URL, so a shared link carries no
  impression. Joins from the Android app store `source = null` (unknown).
- Decision 2 still holds: `recommend` writes nothing at join time; `rsvp` only checks that the
  impression belongs to the user through a hook wired in `main.py`.

## Alternatives considered

- **Served lists only (§6.5 as it was).** Smaller, but rules out replaying any other ranker.
- **Rebuild candidates later from live tables.** Violates INV-10.
- **Runtime `joined_at` through an RSVP hook.** Adds a write to the booking transaction for an
  analysis value that can be derived exactly from stored timestamps.
