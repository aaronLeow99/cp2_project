// Types only, so this package still needs nothing but zod when it runs.
import type { components } from "../../api-client/src/generated/schema";

/**
 * The teams a host is making, before they confirm them (ADR 0030). Nothing here is stored: a
 * suggestion, a move and the way back live on the page until `PUT .../teams`. The web and the App
 * use the same rules, tested in arrangement.test.ts.
 */

type Schemas = components["schemas"];

export type TeamList = Schemas["TeamList"];
export type TeamPerson = Schemas["TeamPerson"];
/** What the server tells the host while teams are on. */
export type HostTeams = TeamList & { without_team: TeamPerson[]; roster_token: string };

export const isHostTeams = (list: TeamList): list is HostTeams =>
  list.without_team !== null && list.roster_token !== null;

/** RSVP ids by team, team 1 first, with what the server said when these teams were made. */
export interface Arrangement {
  teams: string[][];
  /** Goes back with exactly these teams: a newer one would hide who came or left since. */
  rosterToken: string;
  version: number;
}

/** What the host is working on: the teams now, and those before the last suggestion. */
export interface TeamsWork {
  draft?: Arrangement;
  before?: Arrangement;
  /** The last suggestion, when it only repeated the teams there were. The page says so. */
  again?: Arrangement;
}

/** The limits of the API (backend, modules/grouping). */
const MIN_PEOPLE = 4;
const MAX_TEAMS = 50;

/** Two people for each team at least; 0 when there are too few for any teams. */
export const mostTeams = (people: number) =>
  people < MIN_PEOPLE ? 0 : Math.min(MAX_TEAMS, Math.floor(people / 2));

/** Everybody with a confirmed seat, by RSVP id. */
export function everyone(list: HostTeams): Map<string, TeamPerson> {
  const people = [...(list.teams ?? []).flatMap(({ members }) => members), ...list.without_team];
  return new Map(people.map((person) => [person.rsvp_id, person]));
}

/** The confirmed teams as something to change, or undefined before the first time. */
export function confirmedTeams(list: HostTeams): Arrangement | undefined {
  if (!list.teams) return undefined;
  return {
    teams: list.teams.map(({ members }) => members.map(({ rsvp_id }) => rsvp_id)),
    rosterToken: list.roster_token,
    version: list.version,
  };
}

export const emptyTeams = (list: HostTeams, count: number): Arrangement => ({
  teams: Array.from({ length: count }, () => []),
  rosterToken: list.roster_token,
  version: list.version,
});

/** The people who are in no team of these. */
export function withoutTeam({ teams }: Arrangement, list: HostTeams): TeamPerson[] {
  const placed = new Set(teams.flat());
  return [...everyone(list).values()].filter(({ rsvp_id }) => !placed.has(rsvp_id));
}

const teamOf = ({ teams }: Arrangement) =>
  new Map(teams.flatMap((ids, index) => ids.map((id) => [id, index] as const)));

/** Whether both put the same people in the same teams. */
export function sameTeams(one: Arrangement, other: Arrangement): boolean {
  const others = teamOf(other);
  const ones = [...teamOf(one)];
  return (
    one.teams.length === other.teams.length &&
    ones.length === others.size &&
    ones.every(([id, team]) => others.get(id) === team)
  );
}

/** Without the people who left. The rest stays as the host put it, with the token it had. */
function withoutLeavers(arrangement: Arrangement, people: ReadonlyMap<string, TeamPerson>) {
  if (arrangement.teams.every((ids) => ids.every((id) => people.has(id)))) return arrangement;
  return {
    ...arrangement,
    teams: arrangement.teams.map((ids) => ids.filter((id) => people.has(id))),
  };
}

/** The host's work after a new answer; the same object when nothing changed. */
export function keepUp(work: TeamsWork, list: HostTeams): TeamsWork {
  const people = everyone(list);
  const saved = confirmedTeams(list);
  let draft = work.draft && withoutLeavers(work.draft, people);
  // What the host made is what is confirmed: the answer to their own request got lost, or they
  // moved everybody back.
  if (draft && saved && sameTeams(draft, saved)) draft = undefined;
  const before = work.before && withoutLeavers(work.before, people);
  const again = work.again && !isOutdated(work.again, list) ? work.again : undefined;
  return draft === work.draft && before === work.before && again === work.again
    ? work
    : { draft, before, again };
}

/**
 * The host's work after a suggestion, numbered like the teams on the page. One that repeats those
 * teams changes nothing: they keep their order, and the way back stays as it was.
 */
export function withSuggestion(
  work: TeamsWork,
  made: Arrangement | undefined,
  next: Arrangement,
): TeamsWork {
  if (!made || !sameTeams(made, next)) return { draft: next, before: made };
  const again = { ...next, teams: made.teams };
  return { draft: again, before: work.before, again };
}

/** Whether somebody came or left, or teams were confirmed elsewhere, since these were made. */
export const isOutdated = (made: Arrangement, list: HostTeams) =>
  made.rosterToken !== list.roster_token || made.version !== list.version;

/** The host has looked at what changed: from now on these teams stand on the latest answer. */
export const checked = (made: Arrangement, list: HostTeams): Arrangement => ({
  ...made,
  rosterToken: list.roster_token,
  version: list.version,
});

export function move(arrangement: Arrangement, id: string, team: number): Arrangement {
  return {
    ...arrangement,
    teams: arrangement.teams.map((ids, index) => {
      if (index === team) return ids.includes(id) ? ids : [...ids, id];
      return ids.filter((other) => other !== id);
    }),
  };
}

/**
 * The suggested teams with the numbers they have most people in common with. A suggestion comes in
 * random order, so without this nearly everybody would seem to have changed teams.
 */
export function numberedLike(suggested: string[][], before: Arrangement | undefined): string[][] {
  if (!before) return suggested;
  const old = teamOf(before);
  const pairs = suggested.flatMap((ids, team) =>
    suggested.map((_, number) => ({
      team,
      number,
      common: ids.filter((id) => old.get(id) === number).length,
    })),
  );
  const numbered: string[][] = [];
  const placed = new Set<number>();
  for (const { team, number } of pairs.sort((a, b) => b.common - a.common)) {
    if (placed.has(team) || numbered[number]) continue;
    placed.add(team);
    numbered[number] = suggested[team];
  }
  return numbered;
}

/** Who was in another team before, with the index of that team. */
export function changedTeams(
  before: Arrangement | undefined,
  now: Arrangement,
): Map<string, number> {
  if (!before) return new Map();
  const old = teamOf(before);
  return new Map(
    [...teamOf(now)].flatMap(([id, team]) => {
      const was = old.get(id);
      return was === undefined || was === team ? [] : [[id, was] as const];
    }),
  );
}

export type Problem = "outdated" | "tooFew" | "place" | "tooMany" | "empty";

/** Why these teams cannot be confirmed yet, or undefined. The server checks it all again. */
export function problemWith(made: Arrangement, list: HostTeams): Problem | undefined {
  const people = everyone(list).size;
  if (isOutdated(made, list)) return "outdated";
  if (people < MIN_PEOPLE) return "tooFew";
  if (made.teams.length > mostTeams(people)) return "tooMany";
  if (withoutTeam(made, list).length > 0) return "place";
  if (made.teams.some((ids) => ids.length === 0)) return "empty";
  return undefined;
}
