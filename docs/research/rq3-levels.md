# RQ3: teams on three discrete levels (T-W8.04)

GatherX asks for a level (Beginner, Intermediate, Advanced), not a number, so the benchmark was repeated on levels 1, 2
and 3. The decision it supports is [ADR 0030](../adr/0030-teams-and-hidden-ratings.md) and D-22. `publication-v1` and
`publication-v2` do not change. A test shows that 1, 2, 3 and 20, 25, 30 give the same teams, so there is no experiment
on the distance between the starts.

## Result: `levels-v1`

The owner's script, now `research/rq3/levels.py`: 360 synthetic cases (4 to 30 players, 2 to 5 teams)
with levels 1, 2 and 3 in three mixes, 0%, 25% or 60% of all pairs already teammates, weights 0.7 and
0.3, five algorithm seeds and 15,680 scored candidates per run. Each case counts once, with the median F
of its five seeds; lower is better. CP-SAT certified the optimum of all 252 cases with at most 16
players.

| Method | Median F | Better, same, worse than snake | Optimum reached (of 252) |
|---|---|---|---|
| Snake | 0.1625 | | 106 |
| One random draw | 0.3000 | 26, 67, 267 | 45 |
| Random search, same budget | 0.1000 | 228, 132, 0 | 218 |
| GA started from snake | 0.0875 | 228, 132, 0 | 239 |
| Local search | 0.0875 | 228, 132, 0 | 252 |

- Local search starts from snake, so it can never be worse.
- Most of the gain is from separating earlier teammates. With no earlier teammates it beats snake in 16
  of 120 cases, with 25% in 105 of 120 and with 60% in 107 of 120. Until people have been in teams
  together, its teams will often score the same as snake's.
- One run can miss what the median reaches: in 2 of the 252 cases at least one seed missed the optimum.
  Online there is one run per suggestion.
- The rerun on 2026-12-25 (six workers, 205 s) equals the owner's file (sha256 `2c0c564f...`) in all
  7,812 rows and every column except the run time. Files:
  [manifest](../../research/artifacts/rq3/levels-v1/manifest.json),
  [runs](../../research/artifacts/rq3/levels-v1/runs.csv).
- The cases are synthetic. They say nothing about whether people find the teams fair.
