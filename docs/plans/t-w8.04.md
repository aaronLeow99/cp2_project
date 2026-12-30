# T-W8.04: automatic teams

> **Record of a finished plan.** It shows how this part was planned and built. The current state is in
> `docs/architecture/system_design.md` and `PLAN.md`. PR numbers and commit ids refer to the original private repository.

Status: PR 1 (#123) and PR 2 (#126) done, PR 3 in review. D-22, D-31, D-42; [ADR 0030](../adr/0030-teams-and-hidden-ratings.md).
Plan approved by the owner on 2026-12-25. The design is in the ADR and `system_design.md` §6.7, §7.4,
§9.3 and §13; this file holds the order and the acceptance.

## PR 1: ADR and the three-level experiment

- ADR 0030 accepted; `system_design.md`, `PLAN.md` and the roadmap follow it.
- The RQ3 experiment on three discrete levels (D-31), below. `publication-v1` and `publication-v2` do
  not change.
- A test shows that 1, 2, 3 and 20, 25, 30 give the same teams, so no experiment on the distance
  between the starts (owner).

### Result: `levels-v1`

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

## PR 2: teams from the levels (migration 0043)

- `teams_enabled` on create, edit and read; optional, so requests from older clients still work.
  Turning it on is refused where the category asks for no level or the activity allows fewer than 4
  players.
- Suggest, confirm and read teams (§9.3); one chat notice `teams_confirmed`, no push and no email.
- The teams answer tells the host how many people have no team yet, for the manage page. No
  notification (owner, 2026-12-25).
- Tests: INV-14; every confirmed person exactly once; somebody leaving or joining while the host
  confirms is refused with a conflict; who can read teams (host, confirmed, open offer) and who cannot;
  no level in what members get (INV-29); a deleted person shows as "Deleted user"; the order of teams
  and people says nothing about strength.
- 0043 from an empty database and from 0042, and down again.
- Added in the review (owner, 2026-12-26): a roster token in the teams answer (host only) and in the
  suggestion, required when confirming, so that a person who leaves and comes back with another level
  makes older teams out of date; at most 30 suggestions in 10 minutes for each host (429).

Built in `modules/grouping`; the details that were still open are in the addendum of ADR 0030 and the
API in `system_design.md` §9.3. Tests: `test_teams.py`, `test_migration_0043.py`.

## PR 3: results and ratings (migration 0044)

- `openskill==6.2.0` in the backend (48 kB wheel, no dependencies, the version research uses).
- Enter, change or clear one result; ties allowed; closed 24 hours after the end.
- Tests: INV-09 (the same result applied twice changes each rating once, also at the same time);
  INV-31 (no API answer, event, notification or log has a rating); no-show and excused people left out
  and `unknown` kept (INV-11); an account deleted while a result is applied keeps no rating.
- 0044 from an empty database and from 0043, and down again.

Built in `modules/grouping` and `ml/ratings.py`; the details that were still open are in the second
addendum of ADR 0030 and the API in `system_design.md` §9.3. Tests: `test_teams.py` (from "The result"
on), `test_ratings.py`, `test_migration_0044.py`, `test_account_deletion.py`.

The web page and the App follow in their own tasks.
