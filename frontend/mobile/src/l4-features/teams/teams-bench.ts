// What a host is making on the Teams tab, before they confirm the teams or save the result (ADR 0030). It is
// kept here and not in a screen: a suggestion that arrives after the host has left the tab, or the Manage page,
// is there when they come back, and so are the places they have picked. In memory only, and gone when nobody is
// signed in any more. The rules themselves are shared with the web (arrangement.ts and team-result.ts in
// frontend/shared/schemas/src). No React Native APIs, so tests/mobile/teams.test.mjs can run it.
import { createStore, type StoreApi } from "zustand";

import { errorKey, type TranslationKey } from "../../lib/errors";
import { changedTeams, checked, confirmedTeams, emptyTeams, keepUp, move, numberedLike, withSuggestion, type Arrangement, type HostTeams, type PickedPlaces, type TeamList, type TeamsWork } from "../../lib/schemas";
import type { TeamsApi } from "./teams-api";

type Action = "suggest" | "confirm" | "result";
export type BenchState = {
  /** What is not confirmed yet. */
  work: TeamsWork;
  /** The number of teams the host picked, or undefined for the usual one. */
  choice: number | undefined;
  /** The result the host has picked and not saved. */
  picked: PickedPlaces | undefined;
  /** The places last sent, or null when the result was to be cleared. */
  asked: number[] | null;
  /** The request that is on its way. Nothing else changes the teams meanwhile. */
  running: Action | null;
  failed: { action: Action; key: TranslationKey } | null;
};
export type TeamsBench = StoreApi<BenchState>;

const benches = new Map<string, TeamsBench>();

/** The host's bench for one activity: always the same one, until `clearTeamsBenches`. */
export function teamsBench(activityId: string): TeamsBench {
  let bench = benches.get(activityId);
  if (!bench) benches.set(activityId, (bench = createStore<BenchState>()(() => ({ work: {}, choice: undefined, picked: undefined, asked: null, running: null, failed: null }))));
  return bench;
}

/** An answer that is still on its way then ends on a bench that nobody can reach. */
export const clearTeamsBenches = () => benches.clear();

/** The teams on the page: the host's own, or the confirmed ones, or none before the first time. */
const shown = (bench: TeamsBench, list: HostTeams) => {
  const { draft, before } = keepUp(bench.getState().work, list);
  return { draft, before, made: draft ?? confirmedTeams(list) };
};

/** Runs one request at a time. Returns its answer, or undefined when it failed or did not run. */
async function run<T>(bench: TeamsBench, action: Action, request: () => Promise<T>, done: (answer: T) => Partial<BenchState>): Promise<T | undefined> {
  if (bench.getState().running) return undefined;
  bench.setState({ running: action, failed: null });
  try {
    const answer = await request();
    bench.setState(done(answer));
    return answer;
  } catch (cause) {
    bench.setState(({ work }) => ({
      failed: { action, key: errorKey(cause, "activity:manage.failed") },
      // Beside the error of a suggestion the page does not go on about the one before it.
      work: action === "suggest" ? { draft: work.draft, before: work.before } : work,
    }));
    return undefined;
  } finally {
    bench.setState({ running: null });
  }
}

/**
 * Asks for `count` teams. Returns how many people changed teams, "same" when the suggestion only repeats the teams
 * on the page, or undefined without a suggestion.
 */
export async function suggestTeams(bench: TeamsBench, list: HostTeams, count: number, suggest: (count: number) => ReturnType<TeamsApi["suggest"]>): Promise<number | "same" | undefined> {
  const { draft, before, made } = shown(bench, list);
  let changed: number | "same" | undefined;
  await run(
    bench,
    "suggest",
    () => suggest(count),
    ({ teams, roster_token }) => {
      const ids = teams.map(({ members }) => members.map(({ rsvp_id }) => rsvp_id));
      const next = { teams: numberedLike(ids, made), rosterToken: roster_token, version: list.version };
      const work = withSuggestion({ draft, before }, made, next);
      changed = work.again ? "same" : changedTeams(made, next).size;
      return { work };
    },
  );
  return changed;
}

/** Sends the host's teams. Returns whether they are confirmed now. */
export async function confirmTeams(bench: TeamsBench, list: HostTeams, confirm: (made: Arrangement) => Promise<unknown>): Promise<boolean> {
  const { draft } = shown(bench, list);
  if (!draft) return false;
  let done = false;
  await run(
    bench,
    "confirm",
    () => confirm(draft),
    () => {
      done = true;
      return { work: {} };
    },
  );
  return done;
}

/** Sends a place for each team, or null to clear the result. Returns whether that is saved now. */
export async function saveResult(bench: TeamsBench, { version }: TeamList, places: number[] | null, save: (version: number, places: number[] | null) => Promise<unknown>): Promise<boolean> {
  let done = false;
  await run(
    bench,
    "result",
    () => {
      bench.setState({ asked: places });
      return save(version, places);
    },
    () => {
      done = true;
      return { picked: undefined };
    },
  );
  return done;
}

/** What the host picks for these teams; not while a request is on its way. */
export function pickPlaces(bench: TeamsBench, { version }: TeamList, places: (number | null)[]): void {
  if (!bench.getState().running) bench.setState({ picked: { version, places }, failed: null });
}

/** A change by hand; not while a request is on its way. Returns whether it was made. */
function change(bench: TeamsBench, list: HostTeams, next: (now: ReturnType<typeof shown>) => TeamsWork | undefined): boolean {
  const work = bench.getState().running ? undefined : next(shown(bench, list));
  if (work) bench.setState({ work, failed: null });
  return work !== undefined;
}

export const startByHand = (bench: TeamsBench, list: HostTeams, count: number) =>
  change(bench, list, ({ made }) => ({ draft: emptyTeams(list, count), before: made }));

/** The first change to confirmed teams: the way back is to what members see now. */
export const putInTeam = (bench: TeamsBench, list: HostTeams, rsvpId: string, team: number) =>
  change(bench, list, ({ draft, before, made }) => made && { draft: move(made, rsvpId, team), before: draft ? before : made });

export const bringBack = (bench: TeamsBench, list: HostTeams) => change(bench, list, ({ before }) => before && { draft: before });

/** The host has looked at who came or left: these teams go on with the latest answer. */
export const markChecked = (bench: TeamsBench, list: HostTeams) =>
  change(bench, list, ({ draft, before }) => draft && { draft: checked(draft, list), before });
