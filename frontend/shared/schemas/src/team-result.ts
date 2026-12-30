/**
 * The result of the confirmed teams (ADR 0030 decision 8): a place for each team, team 1 first,
 * and 1 is the best. The web and the App use the same rules, tested in team-result.test.ts.
 */

/** What the host has picked and not saved. It belongs to one version of the teams. */
export interface PickedPlaces {
  version: number;
  /** Null for a team that has no place yet. */
  places: (number | null)[];
}

/**
 * The places as the server saves them. Only the order counts: teams that drew share a place and
 * the next one is left out, as in 1, 1, 3.
 */
export const rankedPlaces = (places: readonly number[]): number[] =>
  places.map((place) => 1 + places.filter((other) => other < place).length);

/** Whether both say the same, however the places are numbered. Null is no result. */
export function sameResult(
  one: readonly number[] | null,
  other: readonly number[] | null,
): boolean {
  if (!one || !other) return one === other;
  const others = rankedPlaces(other);
  return (
    one.length === other.length &&
    rankedPlaces(one).every((place, team) => place === others[team])
  );
}

/** Whether this team, by its index, shares its place with another. */
export const isTied = (places: readonly number[], team: number): boolean =>
  places.some((place, other) => other !== team && place === places[team]);

/** With exactly two teams the host says who won, or that it was a draw, and picks no places. */
export const TWO_TEAM_RESULTS = { first: [1, 2], second: [2, 1], draw: [1, 1] } as const;
export type TwoTeamResult = keyof typeof TWO_TEAM_RESULTS;

export function twoTeamResult([first, second]: readonly (number | null)[]): TwoTeamResult | null {
  if (first === null || second === null) return null;
  if (first === second) return "draw";
  return first < second ? "first" : "second";
}

/** From this moment, 24 hours after the end, the result is final. Attendance closes then too. */
export const resultCloses = (endsAt: string): Date => new Date(Date.parse(endsAt) + 86_400_000);
