# T-W8.04: automatic teams

Status: PR 1 in progress. D-22, D-31, D-42; [ADR 0030](../adr/0030-teams-and-hidden-ratings.md).
Plan approved by the owner on 2026-12-25. The design is in the ADR and `system_design.md` §6.7, §7.4,
§9.3 and §13; this file holds the order and the acceptance.

## PR 1: ADR and the three-level experiment

- ADR 0030 accepted; `system_design.md`, `PLAN.md` and the roadmap follow it.
- The RQ3 experiment on three discrete levels (D-31): the owner's script and results, rerun here under
  a new version name. `publication-v1` and `publication-v2` do not change. Pending.
- A test shows that 1, 2, 3 and 20, 25, 30 give the same teams, so no experiment on the distance
  between the starts (owner).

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

## PR 3: results and ratings (migration 0044)

- `openskill==6.2.0` in the backend (48 kB wheel, no dependencies, the version research uses).
- Enter, change or clear one result; ties allowed; closed 24 hours after the end.
- Tests: INV-09 (the same result applied twice changes each rating once, also at the same time);
  INV-31 (no API answer, event, notification or log has a rating); no-show and excused people left out
  and `unknown` kept (INV-11); an account deleted while a result is applied keeps no rating.
- 0044 from an empty database and from 0043, and down again.

The web page and the App follow in their own tasks.
