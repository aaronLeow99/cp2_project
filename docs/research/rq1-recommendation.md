# RQ1: offline recommendation replay (T-6.08)

Approved by the owner on 2026-12-21 (D-26). Scope is an offline comparison under
[system design §11](../architecture/system_design.md#11-rq1-recommendation).
T-W8.01 owns production integration and experimentation. D-06 sets NDCG@10
as the offline primary metric. The online primary metric remains undecided.

## Requests, candidate snapshots and relevance

Extend the synthetic research data with a versioned RQ1 generator alongside
`research/simulation/generate.py`. The existing `synthetic_v1` has timestamped
publish, RSVP and outcome records, but its roughly uniform booking policy and
limited activity metadata cannot exercise §11 adequately. Preserve that frozen
dataset. For the new replay, generate a dated activity inventory and request
stream, plus time-stamped preference, booking, activity, location and availability
events needed by the rankers or eligibility rules. Use synthetic people and places.

At each request time `t`, materialize the user context and candidate state from
events available at `t`. Apply one shared §11.1 mask covering public and published
activities that have yet to start, radius (with centroid fallback), skill range,
nonoverlapping confirmed/offered RSVPs, seat or waitlist availability, blocking,
and exclusion of the user's hosted or already joined activities. Reuse the
`Ranker` contract and snapshot field definitions where they fit. A research
snapshot may include additional §11 signals with explicit as-of timestamps.
Freeze and hash each candidate set before adding labels. Every method gets the
same set. Report requests lost to empty inventory and disclose any candidate cap.

Binary relevance: assign `1` when the replayed synthetic participant
first confirms a candidate RSVP after the request and within 24 hours, before the
activity starts. Attribute each confirmation once to its latest preceding eligible
request for that participant and activity. Assign `0` to the other candidates
once the request's label window has fully matured. Exclude truncated windows
and distinguish positives outside the snapshot from positives in it. A waitlist
entry alone, a previously confirmed seat, or later attendance verification does
not qualify as a positive. The generator simulates choices from latent interests,
availability and stochastic variation independently of the four rankers and their
formulas. Latent variables and realized choices never enter ranking features.
Report no-positive requests separately. Reserve NDCG and Recall for requests
with an eligible positive and use the same evaluable requests for every method.

## Ranking methods and metrics

| Method | Proposed scoring and tie-breaking |
|---|---|
| Chronological | Reuse `ChronologicalRanker`: soonest start, then activity ID. |
| Popularity | Sort by the count of distinct non-host confirmed members visible at `t`, then soonest start and activity ID. |
| Weighted | Use §11.1 weights for interests, skill fit, distance, time preference, social signals and urgency. Freeze each [0, 1] normalization and renormalize missing signals for cold start. Break ties by earliest start and ID. |
| Weighted + MMR | Use the same relevance score and greedy §11.1 MMR with λ = 0.70. Similarity uses category, venue and start-time proximity (0.6/0.2/0.2). Start with the highest relevance, resolve ties by relevance, earliest start and ID, and return at most ten. |

- Primary: mean request-level NDCG@10 with binary gains and ideal order over the
  qualifying candidates in each snapshot. Compare MMR to each baseline and to
  weighted alone on paired requests. Show estimates and paired 95% intervals
  by resampling synthetic users within each seed, with per-seed results alongside.
- Auxiliary: Recall@10 (found positives / snapshot positives), mean request-level
  category coverage (categories returned / candidate categories), intra-list
  diversity (mean pairwise `1 − Sim`), and counts of total, nonempty, evaluable
  and excluded requests. Calculate coverage for nonempty lists and diversity for
  lists of at least two, and report each denominator separately. List pooled category
  counts and the number of candidates per request for context.

## Folds and leakage controls

Use chronological splits by whole Malaysia calendar days: 60% development (days 0 to 71),
20% validation (72 to 95) and 20% final test (96 to 119). Requests whose 24-hour label window
ends after their fold's last day are discarded, so labels of one fold have matured before the
next starts; the test fold has a two-day follow-up window after the final request day. Three
fixed synthetic seeds (6081, 6082, 6083) each have 600 participants, 600 activities and 120
request days. Support was inspected on development only before the seed list, scale, filters and
metrics were frozen. §11 defaults are the primary configuration. The final test requests are
evaluated once after the freeze, and all four comparisons come from that one run.

- Freeze features by both event and availability time. Later capacity changes,
  cancellations, new preferences, check-ins, revised outcomes or future join
  counts cannot alter a previous context, candidate set or popularity score.
  Derive any learning statistics using only matured pre-cutoff data. Keep label
  attribution and scoring in a separate evaluation stage.
- Test future-event and later-correction mutations, exact cutoff boundaries,
  label-window embargo, identical candidate sets across arms, empty and sparse
  lists, and deterministic ties. Use Hypothesis plus tiny exhaustive metric and
  MMR examples according to the repo algorithm test rules.
- Publish aggregate metrics, paired effects, denominators, seed breakdowns and a
  manifest with data, configuration, commit, and output checksums under the RQ1
  research artifacts. Record validation before the single held-out run.

## Decisions (owner, 2026-12-21)

1. Primary label: a confirmed RSVP within 24 hours of the request and before the start. Verified
   attendance is a supplementary analysis (the same rankers, relevance = confirmed within the window
   and verified as attended).
2. Popularity: distinct non-host members confirmed at the request time.
3. A separate simulator is approved at the scale above, with a 60/20/20 date split. A simulated
   user's choice must come from independently generated latent preferences, never from the ranker
   formulas or the same feature combination. This limit is stated here and with the results.
4. The §11 weights and λ = 0.70 are fixed. Only the normalisation rules are chosen, on development
   and validation, and the test fold is evaluated once.

## Implementation

| Path | Role |
|---|---|
| `backend/src/gatherx/ml/recommend/weighted.py` | Pure `relevance` (renormalised weights), `similarity`, greedy `mmr_order`, `WeightedRanker`, `WeightedMmrRanker`. The six signals come from a caller-supplied function. |
| `backend/src/gatherx/ml/recommend/popularity.py` | `PopularityRanker` with a caller-supplied member count. |
| `research/rq1/simulator.py` | The world: latent preferences, visits, bookings, withdrawals, cancellations, capacity changes, pin drift, moves and attendance outcomes. It imports no ranker, signal or replay code (tested). |
| `research/rq1/replay.py` | Forward sweep over the observed events; builds each request's context, shared §11.1 mask, candidate set (cap 200) and raw as-of evidence, with a digest per request. |
| `research/rq1/signals.py` | Normalisation rules (`Rules`) and the candidate rule grid. |
| `research/rq1/labels.py` | Attribution of confirmations to requests, after the candidate sets are frozen. |
| `research/rq1/metrics.py`, `stats.py` | NDCG@10, Recall@10, category coverage, intra-list diversity; paired user-level bootstrap. |
| `research/rq1/evaluate.py`, `publish.py`, `run.py` | Preparation per seed, scoring, aggregate tables, `freeze` and `evaluate` stages. |
| `research/tests/test_rq1_protocol.py`, `tests/backend/unit/test_weighted_ranker.py` | Tests. |

**World.** Each seed has 12 areas, 36 venues (70% with a point), 600 users (20% join during the
run, so cold start occurs), and 600 activities starting between day -25 and day 140, published 2 to
21 days ahead. A 28-day warm-up produces history before request day 0. Each user opens For You at
random times with a user-specific rate (about 0.35 a day), so a seed has about 24,000 requests.
Public activities are 92% of the total; 4% are cancelled, 8% gain two seats, 6% of confirmations
are withdrawn, 15% of users change a pin, 5% move area, 15% skip self-rating. Attendance outcomes
are `attended`, `no_show` or `unknown` (12%) and arrive after the end, as in `synthetic_v1`.

**Choice model.** At each visit the user compares every open public activity she has not joined
and that does not clash with a confirmed seat, plus an outside option. Latent utility terms: a
category taste (continuous), a three-dimensional activity vibe, distance in travel minutes with a
congestion factor per area pair and a travel sensitivity, a circular preferred start hour and
weekday effects, a log lead-time preference, fee sensitivity, a friend graph (4 friends), seat
scarcity, a persistent user-activity effect and Gumbel noise. The user then confirms after a delay
(80% after an exponential delay with a 2-hour mean, 20% after 6 to 70 hours); a full activity gives a waitlist entry, which is
never a positive and is never promoted in this replay. The simulator ignores the user's profile
radius and skill range (it uses distance and skill gaps instead), so a share of positives falls
outside the snapshot and is reported.

**Observed record.** Profiles (radius, home area, up to three ordered pins, self-rated skill when
given, blocked hosts), activities, and time-stamped events: confirmed, waitlisted, withdrawn,
activity cancelled, capacity, pins, moved, attendance. No latent value is exported.

**Signals (frozen).** Interest = pin weight (1.0, 0.7, 0.4 for pins 1 to 3) blended 50/50 with the
user's current booking share of that category (pin only without history). Skill = 1 minus the
distance of the self-rating from the middle of the range over half its width plus one. Time = a
smoothed share of the user's bookings in the activity's daypart and weekday-or-weekend bucket,
scaled by the largest bucket (missing below three bookings). Social = non-host confirmed members who
also shared a past activity with the user, over a saturation count (missing without history).
Distance = exp(-km / scale) from the area centroid to the venue point or area centroid. Urgency =
exp(-hours to start / horizon). A missing signal's weight is renormalised away. The scales form a
grid of 12 combinations (distance 3, 6, 12 km; social saturation 2, 4; urgency horizon 48, 168 h);
the one with the highest pooled validation NDCG@10 of relevance alone is used for Weighted and
Weighted + MMR, and ties keep the grid order.

**Calibration disclosure.** Two simulator constants were set after looking at development support
counts only (requests, bookings, occupancy, candidates per request, positives); no ranker result
was inspected for that. The outside-option utility (5.0) gives about 5.4 bookings per user and
52% seat occupancy; the profile radius choices were widened from 5 to 30 km to 15 to 60 km because
the first set left a median of 8 candidates. The first dry run of all four rankers on the
development fold was made only to check that the code ran; its numbers are not used.

**Limits to quote with every result.** The replay shows behaviour under a simulated supply and
choice process, not user satisfaction or join lift. Both the simulator and the rankers model taste,
skill, distance, time of day, friends and lead time, because those drive real choices too, so
overlap in what they respond to is expected even with separate inputs and forms. Terms with no
ranker counterpart (vibe, fee, persistent pair effect, seat scarcity, outside option, travel
congestion) cap what any ranker can reach. The simulator includes a weak seat-scarcity term, which
favours the popularity baseline as well. Waitlist promotions, invitations and reconfirmation do
not exist in the replay.

## Run

```powershell
$env:PYTHONPATH = "$PWD;$PWD\backend\src"
uv run --project research --locked --group test python -m unittest research.tests.test_rq1_protocol
uv run --project research --locked python -m research.rq1.run freeze --freeze-dir research/artifacts/rq1/freeze-v1
uv run --project research --locked python -m research.rq1.run evaluate --freeze-dir research/artifacts/rq1/freeze-v1 --work research/artifacts/rq1-local/replay-v1 --output research/artifacts/rq1/replay-v1
```

`freeze` selects the rules on development and validation and records the data and code
checksums. `evaluate` refuses to run if the code, protocol or regenerated data changed, claims the
test fold once, and publishes aggregate tables only.

## Results

All numbers come from `research/artifacts/rq1/freeze-v1/` and `research/artifacts/rq1/replay-v1/`
(manifest with checksums). Code commit `9a25e66`, freeze commit `e416528`; the test fold was
evaluated once. Every statement is about the simulated world, not about real users.

**Deviations accepted by the owner (2026-12-21).** The two simulator constants set from development support counts (outside-option utility 5.0 and the 15 to 60 km profile radius) and the normalisation rules at the edge of the grid (urgency horizon 168 h, the largest value on all three axes) are accepted as they are and will not be adjusted or re-run. The published numbers stand with the calibration disclosure above; the grid was not extended.

**Rules chosen on validation.** Highest pooled validation NDCG@10 of relevance alone: distance
scale 12 km, social saturation 4, urgency horizon 168 h (0.554 on validation, 0.504 on development;
development agreed on the same combination). The winner is the largest value on all three grid
axes, so a larger scale might do slightly better; the range of the 12 combinations was 0.529 to
0.554 on validation, small next to the gaps below. The grid was not extended after this.

**Support on the test fold** (days 96 to 119, no truncated windows because of the follow-up days).

| Seed | Requests | Empty inventory | Nonempty | With a positive in the snapshot | No positive | With a verified-attended positive | Positives outside the snapshot | Mean candidates (min, max) |
|---|---|---|---|---|---|---|---|---|
| 6081 | 5,180 | 83 | 5,097 | 317 | 4,780 | 172 | 164 | 13.0 (1, 35) |
| 6082 | 4,945 | 8 | 4,937 | 382 | 4,555 | 215 | 138 | 18.3 (1, 40) |
| 6083 | 5,085 | 8 | 5,077 | 441 | 4,636 | 251 | 155 | 18.8 (1, 43) |
| Pooled | 15,210 | 99 | 15,111 | 1,140 | 13,971 | 638 | 457 | |

Positives in the snapshot number 1,152 (some requests have more than one), against 457 confirmations
attributed outside it. No request reached the 200-candidate cap.

**Primary metric: mean request-level NDCG@10** (1,140 evaluable requests, the same for every method).

| Method | Pooled | 6081 | 6082 | 6083 | Recall@10 pooled |
|---|---|---|---|---|---|
| Chronological | 0.265 | 0.346 | 0.237 | 0.232 | 0.564 |
| Popularity | 0.279 | 0.330 | 0.255 | 0.264 | 0.588 |
| Weighted | 0.508 | 0.561 | 0.462 | 0.511 | 0.854 |
| Weighted + MMR | 0.478 | 0.527 | 0.437 | 0.479 | 0.829 |

**Paired NDCG@10 differences** (pooled, 95% percentile intervals from 2,000 draws that resample the
600 users of each seed; unadjusted for multiple comparisons).

| Contrast | Pooled difference | Per seed (6081, 6082, 6083) |
|---|---|---|
| Weighted + MMR − Chronological | +0.213 [+0.190, +0.235] | +0.181, +0.200, +0.247 |
| Weighted + MMR − Popularity | +0.199 [+0.175, +0.223] | all positive; see `paired-ndcg.csv` |
| Weighted + MMR − Weighted | −0.030 [−0.038, −0.022] | −0.034, −0.025, −0.031 |
| Weighted − Chronological | +0.243 [+0.220, +0.264] | in `paired-ndcg.csv` |
| Weighted − Popularity | +0.229 [+0.205, +0.252] | in `paired-ndcg.csv` |

**List properties** (nonempty lists: 15,111 for coverage, 14,926 with at least two items for diversity).

| Method | Category coverage | Intra-list diversity |
|---|---|---|
| Chronological | 0.903 | 0.873 |
| Popularity | 0.898 | 0.876 |
| Weighted | 0.812 | 0.841 |
| Weighted + MMR | 0.981 | 0.883 |

**Supplementary label (confirmed within 24 hours and verified as attended; 638 evaluable requests).**
NDCG@10: Chronological 0.280, Popularity 0.281, Weighted 0.511, Weighted + MMR 0.485. Weighted + MMR
minus Weighted is −0.027 [−0.037, −0.016]; minus Chronological +0.205 [+0.174, +0.232]. The order
of the methods and the size of the gaps match the primary label.

**Reading.** In this simulated world both relevance rankers beat the two baselines by about 0.2 to
0.24 NDCG@10, with intervals far from zero in every seed. That gap mostly shows that the simulated
users respond to taste, distance and timing, which the baselines ignore; it is not evidence of a
real join lift. MMR gave up about 0.03 NDCG@10 against relevance alone (intervals exclude zero in
every seed) and in return raised category coverage from 0.81 to 0.98 and intra-list diversity from
0.841 to 0.883. Chronological and Popularity were not contrasted with each other; their pooled point
estimates differ by 0.014. Conclusions about whether the diversity gain is worth the loss belong to
the thesis discussion, with the limits above.

**Deviations and notes.**
- A dry run of the publishing code on the validation fold, and an earlier code check on the
  development fold, preceded the test run. Neither fed into any choice.
- `categories.csv` repeats each category three times per list, in seed order (6081, 6082, 6083),
  because category IDs differ by seed and the table was keyed by ID. Counts were not wrong; the pooled
  shares of the candidates, in the same order as the other lists, are in the table below, computed
  by summing the published rows. The code was not changed, because the frozen code checksum would
  no longer match.
- `support.csv` leaves the pooled candidate-count columns blank.

| List (top 10 of each request) | badminton | basketball | board games | cycling | futsal | running |
|---|---|---|---|---|---|---|
| All candidates (252,389) | 0.195 | 0.122 | 0.148 | 0.127 | 0.165 | 0.243 |
| Chronological (137,755) | 0.197 | 0.119 | 0.134 | 0.132 | 0.161 | 0.257 |
| Popularity | 0.185 | 0.123 | 0.107 | 0.132 | 0.179 | 0.274 |
| Weighted | 0.197 | 0.116 | 0.136 | 0.125 | 0.169 | 0.256 |
| Weighted + MMR | 0.186 | 0.131 | 0.140 | 0.139 | 0.168 | 0.235 |

**Handover to T-W8.01.** The pure scorer, MMR and popularity ranker are in
`backend/src/gatherx/ml/recommend/` behind the existing `Ranker` contract; production signals
(`Signals`) must be built from the same §11.1 inputs at request time. The owner decided on
2026-12-21 (D-27) that T-W8.01 still replaces the v0 ranker while the pilot is paused, for everyone
and with no experiment arm; recommendation logging continues.

