# RQ3: benchmark and evidence (T-6.07)

The owner approved the 360 instances, five algorithm seeds, 252 CP-SAT instances, the
snake-initialization ablation and the Wilcoxon comparisons. The benchmark depends on
the algorithms of T-6.06 and the independent research environment. Follow system_design §13
and §14.5. The online trial and the RQ2 data-source decision remain separate.

## Frozen benchmark proposal

- Use `4/2, 6/2, 8/2, 10/2, 12/3, 14/3, 16/4, 20/4, 24/4, 30/5` players/teams.
  Cross three rating distributions (equal, spread, bimodal) with 0%, 25%, and 60% prior-pair
  density targets and four case seeds (1001–1004). Store the sampled graph and realized
  density in the case snapshot. Use scores in hundredths of a rating unit.
- Use seeds 11, 23, 42, 71 and 101 for both GA variants and the random stream. Compare
  one random draw, snake, both GAs, and the best random draw under the completed GA
  evaluation budget. Report both GAs in the primary table and convergence plot. Both
  use the same 80-member population, 200-generation and 16,000-evaluation limits.
- Run CP-SAT once per instance with at most 16 players. Use one solver thread, seed 42,
  a 10-second per-instance limit and the same integer-scaled objective as T-6.06. Record
  solution status, incumbent, best bound and scale. Recompute each solution with the
  common scorer. Use certified optima for exact-gap summaries and show other statuses,
  including timeouts, in the solver table.
- Before the full batch, run 12 prespecified instances at the full per-instance budget,
  with one process and eight CP-SAT attempts. Report the real wall time and observed
  per-method times. Then run the full suite with at most four processes.

## Analysis

- The paired improvement is snake F minus the median of the five GA F values, once
  per instance and separately for both GA variants. Report median and spread and a
  stratified percentile bootstrap 95% interval, sampling instances within each design
  cell, with 10,000 replicates and seed 42.
- Compare each GA against snake with a two-sided Wilcoxon signed-rank test. Round the
  differences to 12 decimal places for numerical ties, exclude exact zeros from ranks,
  and report tie counts, W, raw and Holm-adjusted p-values and signed rank-biserial
  effect size (positive favors GA). Use 9,999 seeded sign permutations for the test.
  Also compute the continuity-corrected normal approximation as a sensitivity check.
  If every pair ties, report the result as untestable. The snake-seeded variant starts
  with the baseline in its population, so its Wilcoxon result describes the synthetic
  benchmark and is not evidence of an improvement independent of that guarantee.
- Record objective, balance, repetition, solve/search wall time, evaluations, actual
  stop conditions, solver status and bounds. Report predicted win imbalance for two-team
  instances using the same frozen OpenSkill parameters and rating snapshots. Evaluate
  the two-second latency threshold using the serial timing sample.

## Verification and artifacts

- [x] Check 360 distinct instances and correct integer scoring, including unequal teams
  and a CP-SAT optimum checked against enumeration.
- [x] Run and report the 12-instance timing sample before launching the full suite.
- [x] Verify 252 CP-SAT attempts, full variant and seed coverage, and recomputed results.
- [x] Export case snapshots, per-run scores, convergence, summary tables, solver table,
  paired statistics, and charts into an ignored `research/artifacts/rq3/` run directory.
  Include SVG/PDF charts for convergence, paired improvements, time versus objective,
  and two-team predicted win imbalance. Save a manifest with data and config hashes,
  code commit, package lock digest, versions, environment and seeds.
- [x] Document aggregate results and any observed limitations.
- [x] Publish the checked CSVs, SVGs and manifest as an auditable replay of the saved run.
- [ ] Push and open the separate T-6.07 PR. Verify CI and stop Compose.

From the repository root in PowerShell, set the import path to the pure backend algorithms.
Use distinct artifact directory names for repeated invocations.

```powershell
$env:PYTHONPATH = (Resolve-Path 'backend/src').Path
uv run --project research --locked --offline python -m unittest research.rq3.test_benchmark
uv run --project research --locked --offline python -m research.rq3.benchmark sample timing-v2
uv run --project research --locked --offline python -m research.rq3.benchmark full benchmark-v2 --workers 4
uv run --project research --locked --offline python -m research.rq3.publish research/artifacts/rq3/benchmark-v2 research/artifacts/rq3/replay
```

## Serial timing sample

On the Windows Ryzen 7 260 machine, `4ab230a` completed the 12-instance sample in
29.935 wall seconds. Both GAs reached the 200-generation limit for each of five seeds.

| Method | Runs | Median ms | P95 ms |
| --- | ---: | ---: | ---: |
| Snake | 12 | 0.028 | 0.044 |
| Random draw | 60 | 0.027 | 0.040 |
| GA with snake seed | 60 | 148.166 | 193.213 |
| GA without snake seed | 60 | 146.674 | 186.567 |
| Budget-matched random | 60 | 116.215 | 187.058 |
| CP-SAT | 8 | 13.165 | 2,420.983 |

All eight reference solves proved optimal. Extrapolating the measured heuristic
and solver totals to 360 and 252 cases respectively gives about 889 seconds
serial. Before launching the full benchmark, we reported a 5–12 minute estimate
for four processes to allow for solver tails, contention and report generation.

The first full attempt stopped on instance 28. CP-SAT exposed the proven integer
objective 616 through a floating-point bound of 615.9999999999995, which the
wrapper rounded down. A regression test now proves that the OPTIMAL status uses
the independently checked integer objective as its exact bound. Non-optimal
bound reporting remains conservative. None of the partial results were reused.

The corrected commit `03da318` repeated all 12 timing instances in 29.303
seconds. All eight CP-SAT cases again proved optimal and all 120 GA timing
trials finished below the 2-second reference.

## Full results

The corrected commit `03da318b94dfd84b5ce2a7f6d4c1fb5f7734bc24` ran all 360
instances and produced 7,812 records. Four concurrent cases took 220.503 wall
seconds through measurement, before table and plot export. Each of the two GA
variants and the budget-matched random comparison used 15,680 evaluations
per seed. The 200-generation limit was reached before the 16,000-evaluation cap.

| Method | Instances | Median F | F IQR | Median balance | Median repeat penalty | Median ms | Median paired relative improvement over snake |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| Random draw | 360 | 0.21440 | 0.10000–0.31128 | 0.19853 | 0.25000 | 0.024 | — |
| Snake | 360 | 0.10612 | 0.04279–0.18850 | 0.02268 | 0.25000 | 0.027 | — |
| GA with snake seed | 360 | 0.03604 | 0.00182–0.10744 | 0.00698 | 0.05333 | 163.951 | 60.00% |
| GA without snake seed | 360 | 0.03597 | 0.00204–0.11112 | 0.00704 | 0.05333 | 162.003 | 59.02% |
| Budget-matched random | 360 | 0.05113 | 0.00589–0.12404 | 0.01063 | 0.08000 | 123.124 | — |
| CP-SAT | 252 | 0.03859 | 0.00142–0.11404 | 0.00584 | 0.04167 | 6.681 | — |

F, balance and repetition summarize the median of the seeds within each
instance. Runtime columns summarize individual runs. The CP-SAT row uses only
the 252 instances with at most 16 participants. Use the paired, same-instance
reference gaps for comparisons to CP-SAT. All 252 reference solves proved
optimal. The five-seed median matched the exact optimum in 201 seeded cases
and 203 unseeded cases, with a median absolute gap of zero for both. The maximum
gaps were 0.03002 and 0.03502 respectively.

| GA comparison with snake | Median paired F improvement and 95% CI | Median paired B_norm improvement and 95% CI | Median paired R_norm improvement and 95% CI |
| --- | --- | --- | --- |
| With snake seed | 0.05778 [0.05250, 0.06000] | 0.00000 [0.00000, 0.00000] | 0.13583 [0.10556, 0.15385] |
| Without snake seed | 0.05759 [0.05087, 0.06000] | 0.00000 [0.00000, 0.00000] | 0.12500 [0.10000, 0.15000] |

The relative gain is `100 × (F_snake − F_GA) / F_snake` per instance, with
318 defined ratios and 42 zero snake denominators. For the paired components
we select the middle run by integer F and break equal F values by seed.
The component gains add to the weighted F gain within each instance. Their
separately summarized medians can differ from that sum.

| GA comparison with snake | Wins / zero differences / losses | Wilcoxon n | W | Permutation p | Normal approximation p | Rank-biserial |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| With snake seed | 277 / 83 / 0 | 277 | 0 | < 0.001 | 3.53717e-47 | 1.00 |
| Without snake seed | 277 / 83 / 0 | 277 | 0 | < 0.001 | 3.53745e-47 | 1.00 |

Both two-sided sign-permutation tests exclude the 83 zero differences before
ranking. The original 0.0002 is the two-sided Monte Carlo resolution floor
of `2 / (9,999 + 1)` with the plus-one correction. The stored raw estimates
are 0.0002 and Holm-adjusted estimates are 0.0004. The normal values use
SciPy's tie-aware asymptotic test with continuity correction. These p-values
describe the synthetic benchmark and the specified signed-rank null.
[SciPy permutation test](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.permutation_test.html)
and [Wilcoxon test](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.wilcoxon.html).

Seeded GA had lower per-instance median F than unseeded GA in 57 cases,
tied in 249 and had higher F in 54. The median difference was zero. Both
variants recovered similar improvements over snake on these synthetic inputs.
The seeded variant starts with the baseline as an incumbent, and the signed
rank excludes tied cases. These results describe the synthetic benchmark.

## CP-SAT comparison by roster size

Each column reports exact objective matches divided by its number of units.
Pooled seed runs count five runs per case. The median column counts each
case once. The committed [CP-SAT gap table](../../research/artifacts/rq3/publication-v1/solver-gap-summary.csv)
also splits each size by individual seed and records min, quartiles, P95 and
max of both gap measures among misses.

| Players / teams | Seeded, pooled seeds | Seeded, case medians | Unseeded, pooled seeds | Unseeded, case medians |
| --- | ---: | ---: | ---: | ---: |
| 4 / 2 | 180/180 | 36/36 | 180/180 | 36/36 |
| 6 / 2 | 180/180 | 36/36 | 180/180 | 36/36 |
| 8 / 2 | 180/180 | 36/36 | 180/180 | 36/36 |
| 10 / 2 | 178/180 | 36/36 | 179/180 | 36/36 |
| 12 / 3 | 142/180 | 28/36 | 148/180 | 31/36 |
| 14 / 3 | 87/180 | 16/36 | 88/180 | 17/36 |
| 16 / 4 | 73/180 | 13/36 | 66/180 | 11/36 |
| All | 1,020/1,260 (80.95%) | 201/252 (79.76%) | 1,021/1,260 (81.03%) | 203/252 (80.56%) |

| Units among misses | Absolute gap median / P95 | Relative gap median / P95 | Relative gaps undefined at zero optimum |
| --- | --- | --- | ---: |
| Seeded, pooled seeds | 0.00699 / 0.02932 | 33.33% / 502.86% | 1 |
| Seeded, case medians | 0.00575 / 0.02043 | 28.37% / 272.19% | 0 |
| Unseeded, pooled seeds | 0.00639 / 0.02957 | 33.33% / 475.56% | 3 |
| Unseeded, case medians | 0.00603 / 0.02011 | 33.33% / 290.71% | 0 |

The relative gap is `100 × (F_GA − F_opt) / F_opt` when `F_opt > 0`.
Small positive optima can produce large relative gaps for small absolute misses.

## Budget and timing audit

| Method | Runs | Candidate evaluations per run | Setup objective calls per run | Eval cap | Generation cap | Other |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Random draw | 1,800 | 1 | 0 | 0 | 0 | 1,800 |
| Snake | 360 | 1 | 0 | 0 | 0 | 360 |
| GA with snake seed | 1,800 | 15,680 | 1 | 0 | 1,800 | 0 |
| GA without snake seed | 1,800 | 15,680 | 1 | 0 | 1,800 | 0 |
| Budget-matched random | 1,800 | 15,680 | 0 | 1,800 | 0 | 0 |
| CP-SAT | 252 | Unlogged internally | — | 0 | 0 | 252 |

Both GAs evaluated the initial 80 candidates plus 78 new candidates in each
of 200 generations. The two elites retain their cached scores. The candidate
counter excludes one call to score the snake reference during setup, even in
the unseeded variant. Random search consumes all 15,680 matched candidate
evaluations for each paired run. Random and snake finish their single draw or
pass, and CP-SAT finishes with an optimality proof. Reporting-time verification
calls are outside the search budgets. The 16,000-candidate ceiling leaves 320
evaluations unused on each GA run because the generation cap fires first.

The 1–4.5 hour planning range covered all six Phase 6 tasks. The pre-benchmark
T-6.07 estimate was 30–120 minutes, later revised to 5–12 minutes after the
serial sample. Dividing the actual sample extrapolation of 889 seconds by four
gives 222 seconds, close to the measured 220.5 seconds. The inner scorer uses
fixed integer weights, cached team totals and player bitmasks. Bit intersections
with `bit_count` tally repeat pairs, a swap updates two affected teams, and
unmodified elites carry forward their scores. Four independent cases ran in
parallel. All CP-SAT references had at most 16 players and the slowest solved
in 4.94 seconds, below the 10-second cap.

## Published evidence

The [publication directory](../../research/artifacts/rq3/publication-v1)
contains the per-instance and per-run CSVs, derived tables, four SVGs and the
manifest. Artifact hashes are for the committed LF bytes. The manifest points to
the checked-in `research/uv.lock` and records both the measured checkout lock
checksum and the LF form stored in Git. The source benchmark log is local
under `research/artifacts/rq3/benchmark-v2/`. The dataset SHA-256 is
`40795b93aba65f3de1afc86d8982ebcd54423e0636d8c923526a0e0cbc479093` and the
configuration SHA-256 is
`d2d03a85854a4851c830097309c9222ea69b8c3e876d0a09d4fb2b62b2ca9bb5`.
