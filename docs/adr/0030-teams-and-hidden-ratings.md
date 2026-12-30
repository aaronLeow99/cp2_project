# ADR 0030: Teams with hidden ratings

- Status: Accepted 2026-12-25 (owner). Built in the backend: decisions 1 to 7 in T-W8.04 PR 2 (#126,
  migration 0043), decisions 8 to 11 in PR 3 (#130, migration 0044); see the two addenda. Follows
  D-22 and D-42. Note (D-45, owner 2026-12-26): online E-RQ3 experiment arms and the pilot study
  will not be built; completed offline `levels-v1` results stay unchanged.
- Replaces ADR 0026 decision 6 in part, its sentence on INV-09 in decision 9, and its rejected
  alternative "OpenSkill online". Adds an item to the addendum of ADR 0028.
- Changes: `system_design.md` 3.24 -> 3.25 (§5, §6.7, §7.4, §8, §9, §10, §13, §14.1, §15),
  `PLAN.md`, `web-roadmap.md`, `README.md`. Plan: `docs/plans/t-w8.04.md`.

## Context

ADR 0026 decision 6 forms teams from the RSVP levels only: no match results, no online ratings,
OpenSkill offline only. D-42 changes that: the levels give the starting rating, and the result that
the host enters updates it. ADR 0026 rejected this because hosts must enter results and a short
tester round has few games. Both stay true and are accepted here: entering a result is optional, and
without results the teams are as good as ADR 0026 made them.

Categories are broad (ADR 0026 decision 3). Sports holds badminton and football, so one rating per
category would let a badminton result overrule the "Beginner" a person chose for football.

The offline experiment on three levels (`levels-v1`, [plan](../plans/t-w8.04.md)) supports D-22: local
search was better than snake in 228 of 360 synthetic cases and the same in 132, and reached the certified
optimum in all 252 cases that have one; snake reached it in 106.

## Decision

1. **What stays from ADR 0026 decision 6.** Teams exist only where the host turns them on. The switch
   is offered when the category asks for a level and the activity allows at least 4 players, and can
   be changed until the start. The host generates, adjusts and confirms. Members see teams only after
   that. The method is snake-start local search (D-22), the same for everyone, with no arms.
2. **Who is placed.** The people with a confirmed seat at that moment, with the host when they play.
   At least 4 people; from 2 teams up to half as many teams as people.
3. **The value of a person.** Their rating for this category and the level of this booking. Without
   one, the start of that level: Beginner 20, Intermediate 25, Advanced 30, each with sigma 25/3. The
   host gives no level, and bookings from before levels have none: they count as the activity's level,
   or as Intermediate when the activity is for all levels. While nobody has a result, the distance
   between the starts changes nothing: §13 divides by the highest minus the lowest value, so 1, 2, 3
   and 20, 25, 30 give the same teams (a test shows it).
4. **One rating per person, category and level.** A person's choice of level always counts, and
   somebody who moves up starts at the new level. It costs speed: results are shared among more
   ratings.
5. **The suggestion is not stored.** It is computed in the request, outside a transaction. It avoids
   people who were in the same team in an earlier, completed activity of the category (weights 0.70
   and 0.30, §13). The order of the teams and of the people in them is random, because snake puts the
   strongest first.
6. **Confirming.** The host sends the whole assignment: every confirmed person exactly once, no empty
   team. Members then see it, and the chat gets one notice (unread, no push, no email). The host can
   confirm again until the activity ends or a result is entered.
7. **People who leave or arrive afterwards.** Confirmed teams never change by themselves. Who left is
   no longer shown. Who arrived is not in a team yet: the API tells the host how many people that is,
   for the manage page, and the host places them or generates again. The host gets no notification, as
   for joins and leaves today.
8. **The result.** One per activity: a place for each team, ties allowed. The host enters, changes or
   clears it from the start until 24 hours after the end, when attendance closes. Members see it.
9. **Updating ratings.** Once, after attendance has closed, with OpenSkill's Plackett-Luce model and
   its defaults. People marked no-show or excused are left out; `unknown` is not absent (INV-11).
   At least two teams must still have people. No correction is possible afterwards, so nothing has to
   be recomputed.
10. **Ratings are internal.** No API answer, event, notification, log line or export has a rating, a
    team strength or a balance number, not for the host and not for the person.
11. **Deleting an account (ADR 0028, addendum item 8).** The ratings are deleted. Teams of activities
    that have not started lose the person through the existing leave. Teams of started and ended
    activities are history: they stay and show "Deleted user". A result that is applied later does not
    write a rating for a deleted or deactivated account.

## Invariants

- INV-09 returns: the result of an activity changes each person's rating at most once.
- INV-14 holds for every suggestion. For a confirmed assignment: each confirmed person exactly once.
- INV-31 is new: a rating never leaves the server (decision 10).

## Not built

- `grouping_runs`, `pair_history` and a rating history (§6.7). Past teammates are read from the
  confirmed teams. E-RQ3 would need the runs; it waits for the pilot (D-25).
- The `grouping.completed` and `grouping.failed` events and the Celery job: the search stops after 15,680
  scored candidates. In `levels-v1` that took a median of 68 ms and at most 125 ms on the development PC,
  with six runs at once. It is not measured on the server.
- Several matches in one activity, and leaving out a person who did not show up.

## Alternatives rejected

- One rating per category: see Context.
- One rating per tag (badminton, football): tags are optional and carry no skill level (ADR 0026,
  amendment to decision 3).
- Store suggestions as drafts: more states and tables, only to keep an unconfirmed page after a reload.
- Reshuffle by itself when somebody leaves: people may already know their team.
- Apply a result at once and recompute after a correction: needs result versions, a rating history and
  a recomputation for everyone who played later.

## Consequences

- The search helps most once people have been in teams together. Without earlier teammates it beat snake
  in 16 of 120 cases.
- One result per activity moves a rating slowly. In a short tester round the ratings will hardly
  matter; the levels do the work.
- Once results have moved some ratings, the distance between the starts does matter: it sets how many
  results a person who chose the wrong level needs. 5 points is a choice and was not measured.
- Teams can be shown before the start, so they may change who comes. The pilot has to decide on this
  before E-RQ2 and E-RQ3 run on the same activities (§14.1).
- A category still mixes sports within one level.
- The host sees the levels (INV-29) and can generate again and again, so they can guess a little about
  a rating from the suggestions. Random order limits this and does not remove it.
- OpenSkill adds up a team, while §13 compares averages. With uneven teams the larger one is expected
  to win, which is wrong where the extra player only rotates.
- A host can enter a wrong result. It only affects how later teams are balanced.

## Addendum 2026-12-26: details settled while building PR 2

1. **Who arrives (decision 7).** Somebody who leaves and comes back has arrived: they have no team until
   the host confirms again. Votes and gear claims follow the same rule (INV-27, ADR 0019).
2. **The switch (decision 1).** An edit that makes teams impossible turns them off, because a client that
   does not know teams must still be able to make it. A request that asks for teams at the same time is
   refused. Turning teams off hides confirmed teams and does not delete them.
3. **Confirming again (decision 6).** Every change posts one chat notice, `teams_confirmed`. Sending the
   teams that are already saved changes nothing and posts nothing, so a request can be repeated.
4. **Something changed meanwhile.** The host sends the version of the teams they saw and a roster token.
   The token stands for who has a confirmed seat and since when. Another version, or another token
   because somebody left, arrived, or left and came back, is a conflict. The version and the RSVP ids
   alone miss the last case. The token has no level in it and only the host gets it (owner,
   2026-12-26). So it stays the same when somebody changes their level without leaving, which the host
   is not told about either; the teams they confirm then still use the level of the suggestion.
5. **Order (decision 5).** A suggestion has a random order. Confirmed teams keep the host's numbers and
   list their people by name.
6. **After the end** the teams stay readable for members. After a cancellation there are none.
7. **How often (decision 5).** A host gets at most 30 suggestions in 10 minutes, over all their
   activities; only requests that lead to a search count (owner, 2026-12-26). Confirming has no limit.

## Addendum 2026-12-26: details settled while building PR 3 (accepted 2026-12-27, owner)

1. **Places (decision 8).** One for each team, also for a team that everybody has left. Only the order
   counts; the server saves shared places with the next one skipped (1, 1, 3). A result belongs to one
   version of the teams, so it cannot end up at teams it was not meant for. While there is one, the teams
   cannot change; clearing it opens them again until the end.
2. **Moved to another day.** An activity that has started can still be moved to a later time. Its result is
   removed with the move, because the activity has not been played.
3. **Who counts (decision 9).** The people who still have the seat they had when the teams were confirmed,
   without those marked no-show or excused. When fewer than two teams have people left, nothing changes and
   the result is finished.
4. **When (decision 9).** In the job that finalises attendance, as its last step in a transaction of its
   own. If the worker stops in between, the next attempt of the job does it.
5. **A deleted or deactivated person (decision 11)** counts with the start of their level when the others'
   ratings are computed, and gets nothing written. The account rows are held while the ratings are written,
   so a deletion at the same moment either comes first or waits, and then its cleanup removes the row.
6. **No notice.** Nobody is told about a result; members see it where they see the teams.
7. **Database errors** quote the values of a row. The worker logs and stores only the type of an error, so
   a failure while saving ratings shows none (a test does it).
