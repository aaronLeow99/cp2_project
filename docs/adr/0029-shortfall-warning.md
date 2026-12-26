# ADR 0029: The shortfall warning for hosts

- Status: Accepted 2026-12-24 (owner, with the T-W8.02 plan); built (#108 backend, #117 web, #124
  Android). This includes the use of attendance data that D-41 leaves to the project lead.
- Amended by D-45 (owner, 2026-12-26): the formal online pilot, scheduled predictions, intervention
  arms and research export (decision 6) will not be built; this rolling-average shortfall warning
  is the permanent production behaviour. Completed offline RQ2 results in ADR 0024 stay unchanged.

## Context

An activity can have enough bookings and still be short of people on the day, because some of them
do not come. INV-13 lets the host know this about the whole activity, in words, and never about a
person. D-24 and ADR 0024 fix the method: a Beta-Binomial attendance probability for each
participant and the Poisson-binomial chance that fewer than the minimum come. Two things were open:

- ADR 0024 centres the estimate on the no-show rate of a GatherX training period. There is no such
  period before the pilot.
- INV-13 forbids a warning when so few people have joined that it would point to one person. It
  leaves that number to the T-W8.02 plan.

## Decision

1. **The average rolls.** Until the pilot freezes its own, the average no-show rate comes from the
   confirmed outcomes of the last 12 months, all people together. Each person's record uses the
   same 12 months. The prior strength stays at ten.
2. **It starts with enough data.** At least 30 outcomes from at least 10 people, with both
   attendances and no-shows among them. Before that there is no warning.
3. **What counts.** The current attendance label, when it is attended or no-show and a check-in or
   the host set it. `unknown` is never a no-show (INV-11). Excused and cancelled outcomes, host
   seats, bookings the host removed, and accounts that are deactivated or deleted do not count.
4. **When it shows.** From 24 hours before the start until the start, while the activity is
   published, when the chance of falling short is over 25% and all of these hold:
   - at least five confirmed participants besides the host;
   - at least as many bookings as the minimum (with fewer, the page already says how many are
     missing);
   - the chance is still over 25% when any one participant's record is replaced by the average.
   The host's own seat counts as certain.
5. **What the host gets.** `GET /activities/{id}/risk` answers `may_fall_short` or null, to the
   creator of the activity only. Null gives no reason and does not mean that enough people will
   come. The manage page and the host's view of the activity page show the text.
6. **Computed on request.** The estimate is made when the host opens the page. No individual or
   activity estimate is stored or logged. There is no notification, no scheduled prediction and no
   research export before the pilot.
7. **The same for everyone.** There are no arms. Nobody is asked to reconfirm, and no participant
   gets a message because of an estimate.

## Alternatives rejected

- The average for everyone, without personal records: simpler and more private, but not the method
  the pilot evaluates (D-24).
- A percentage, or "enough people will come": the host could work backwards from it, and the
  estimate is not that exact.
- A fixed average until the pilot: it would rest on a guess or on medical appointments, which
  ADR 0024 rules out.

## Consequences

- There may be no warning for weeks, because labels exist only when hosts confirm attendance.
- Small groups, such as badminton doubles, never get one.
- Friends often come or stay away together. The method treats people as independent, so it
  understates the chance of a large drop.
- Hosts who mark everyone present without checking make the average look better than it is.
- 30 outcomes are a low start: the average can still be far from the true rate, and one person who
  often stays away can move it. That changes the estimate for every activity in the same way.
- A host who looks again after somebody joins or leaves can learn a little about the group's records.
  The rule about replacing one record limits this; it does not remove it.
