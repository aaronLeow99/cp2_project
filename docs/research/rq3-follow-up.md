# RQ3: stronger baselines (T-6.07 follow-up)

## Goal and scope

After PR #55 merges, compare both GA initializations with budget-matched random search
and snake-start local search on the 360 synthetic instances from T-6.07. Keep the frozen
design and benchmark inputs, five algorithm seeds (11, 23, 42, 71, 101), and the published
version 1 files. Publish the new evidence under `research/artifacts/rq3/publication-v2/`.
The 252 certified CP-SAT results remain available in version 1.

## Milestones and validation

- [x] Extend the existing exact integer scoring with explicit tenths for sensitivity runs.
  Add snake-start first-improvement hill climbing. Scan pairs of positions in different
  teams in lexicographic order, moving on the first strictly better score. After a full
  failed scan, restart from the best solution seen with two distinct randomly chosen
  cross-team swaps. Score only the resulting perturbed assignment. Count the initial
  snake score, each neighbor, and each restart against 15,680 evaluations. Test the
  result, budget, and convergence using independent score and neighborhood checks.
- [x] At 0.7/0.3, reuse the original snake and GA results and verify their inputs and
  scores. Replay the original random stream, checking every saved best assignment and
  exact score, and save its convergence trace. Run the new local baseline. At 0.5/0.5
  and 0.9/0.1, run both GAs, snake, local and budget-matched random search on the same
  grid with the same seeds. Verify complete run coverage and score/evaluation accounting.
- [x] Select the middle of the five objective scores per method and instance, with
  seed as tie-breaker. Use that same assignment for its B_norm and R_norm. Show
  paired improvements as baseline minus GA. Report 95% percentile intervals from
  10,000 instance bootstrap resamples within roster size, team count, rating regime
  and prior-pair density strata. Report the three density strata separately, including
  zero F difference counts, and show balance harm by density, rating regime and roster size.
- [x] Test the 18 overall GA vs baseline comparisons (two GA variants, three baselines,
  three weight settings) as a single Holm family. For each, report the two-sided
  Wilcoxon W, nonzero n, excluded zeros, signed rank-biserial effect, and primary p
  value from 9,999 sign resamples (enumeration when feasible), with continuity-corrected
  normal p values for sensitivity. Apply Holm across the full family to each p-value
  calculation. Density and balance breakdowns are descriptive.
- [x] Publish per-run and per-instance CSVs, summary tables, convergence SVG and
  checksum manifest. Verify the committed bytes, individual 5 MB limit and unchanged
  version 1, and document the weight sensitivity. CI is tracked in the pull request.

## Decisions

- Count 15,680 candidate evaluations for each stochastic method. Both GAs retain the
  separate snake setup score used in version 1 and the 200-generation limit.
- Convergence uses the median over five seeds within each instance at each checkpoint,
  then the median and interquartile range across instances. Snake scores form the
  deterministic reference. Balance harm is an exact increase in B_norm for the
  objective-median assignment compared with snake on the same instance.

## Reproduce

From the repository root, with the locked research environment and `backend/src` on
`PYTHONPATH`, run:

```sh
uv run --project research --locked python -m research.rq3.followup research/artifacts/rq3/followup-run-full
uv run --project research --locked python -m research.rq3.publish_followup research/artifacts/rq3/followup-run-full research/artifacts/rq3/publication-v2
```

Use new output directories when repeating the commands. The version 2 manifest
identifies both commits, the seed grid, dataset and configuration hashes, and the
canonical lockfile hash.

## Results

Four Windows workers completed the batch in 695.04 seconds. Each stochastic method
used 15,680 candidate evaluations in all 1,800 runs at each weight. Both GAs stopped
after 200 generations. Local and random search stopped at the evaluation cap. The
original-weight runs also passed a lower-bound check against the 252 saved CP-SAT
optima.

At 0.7/0.3, the median F was 0.02862 for local search, 0.03604 and 0.03597 for GA with
and without snake initialization, 0.05113 for budget-matched random search, and 0.10612
for snake. Each GA had a paired median F gain of zero (95% interval [0, 0]) against
both budget-matched baselines. The signed ranks among nonzero pairs favored the GAs
against random search and favored local search against the GAs. Both directions
persisted at 0.5/0.5 and 0.9/0.1. All 18 primary p values reached the permutation
resolution floor (p < 0.001 before correction, Holm-adjusted p = 0.0036).

At 0.7/0.3, B_norm increased over snake in 33/360 (9.17%) and 35/360 (9.72%)
instances with and without snake initialization, respectively. The largest increase
was 0.16812 for each. All increases were in the 25% or 60% history densities with
spread or bimodal ratings. Both variants had the same 83 exact F ties with snake,
distributed as 54, 14 and 15 across the three density strata. In the 0% stratum,
the median gains came from B_norm, with R_norm fixed at zero. At 25% and 60% the median
B_norm gain was zero and the median R_norm gain was positive.

The [main table](../../research/artifacts/rq3/publication-v2/summary.csv),
[paired comparisons](../../research/artifacts/rq3/publication-v2/paired-overall.csv),
[density breakdown](../../research/artifacts/rq3/publication-v2/paired-by-density.csv),
[balance audit](../../research/artifacts/rq3/publication-v2/balance-harm.csv) and
[convergence figure](../../research/artifacts/rq3/publication-v2/convergence.svg)
describe the frozen synthetic grid. The [manifest](../../research/artifacts/rq3/publication-v2/manifest.json)
lists the complete publication payload.

## Single-process latency for the production candidate

Run `python -m research.rq3.time_local_search` from the repository root with
`backend/src` on `PYTHONPATH` and the locked research environment. The measurement
on 2026-12-21 used Windows 11 and Python 3.14.6 on this AMD workstation. It ran the
existing 12 timing cases (case seed 1001), all five algorithm seeds, and three
serial repeats after one untimed warm-up. Each run completed the 15,680-score
budget. Wall time covers snake initialization and hill climbing. Input construction,
validation, API/database I/O and worker scheduling are outside the timer. P95 is
linearly interpolated within each group.

| Players | Runs | Median (ms) | P95 (ms) | Finished within 2 s |
|---:|---:|---:|---:|---:|
| 4 | 15 | 61.321 | 85.981 | 15/15 |
| 6 | 15 | 60.280 | 82.422 | 15/15 |
| 8 | 15 | 66.101 | 76.931 | 15/15 |
| 10 | 15 | 53.414 | 64.902 | 15/15 |
| 12 | 15 | 58.776 | 64.755 | 15/15 |
| 14 | 15 | 70.624 | 82.483 | 15/15 |
| 16 | 30 | 69.754 | 87.518 | 30/30 |
| 20 | 15 | 69.872 | 87.404 | 15/15 |
| 24 | 15 | 69.729 | 78.865 | 15/15 |
| 30 | 30 | 67.332 | 91.597 | 30/30 |
| **All** | **180** | **64.352** | **86.951** | **180/180 (100%)** |
