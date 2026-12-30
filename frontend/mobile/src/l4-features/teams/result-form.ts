// What the Teams tab says about the result (ADR 0030 decision 8), after the web's TeamsPanel and TeamsResult:
// whether the host can enter it now, and what of it is not saved. The rules about places are shared with the web
// (frontend/shared/schemas/src/team-result.ts). No React Native APIs, so tests/mobile/teams.test.mjs can run it.
import type { TranslationKey } from "../../lib/errors";
import type { Activity } from "../../lib/models";
import { isTied, resultCloses, sameResult, type TeamList } from "../../lib/schemas";
import type { BenchState } from "./teams-bench";

type Times = Pick<Activity, "starts_at" | "ends_at">;

/** The server's reason when the time for a result is over. */
export const RESULT_CLOSED: TranslationKey = "activity:teams.errors.resultClosed";

/**
 * How many of the start and the end have passed since the server's last answer. An answer from before the start
 * cannot say yet that a result can be entered, so the page asks again; and once more at the end, because the
 * phone's clock may have been a little fast at the start.
 */
export const passedSince = ({ starts_at, ends_at }: Times, answered: number, now: number): number =>
  [starts_at, ends_at].map((time) => Date.parse(time)).filter((time) => answered < time && time <= now).length;

type Now = {
  now: number;
  /** The server is being asked again, because of `passedSince`. */
  asking: boolean;
  /** The page shows teams that are not confirmed. */
  drafting: boolean;
};

/** "open" while the host can enter, change and clear it, "over" after that, undefined when there is nothing to say. */
export function resultStage(activity: Times, list: TeamList, { now, asking, drafting }: Now): "open" | "over" | undefined {
  if (!list.teams) return undefined;
  // Not beside teams that are not confirmed: "Team 1 won" would be about other people.
  if (list.can_set_result && now < resultCloses(activity.ends_at).getTime()) return drafting ? undefined : "open";
  return now >= Date.parse(activity.ends_at) && !asking ? "over" : undefined;
}

/** What the form shows: the places the host has picked for these teams, or else the saved ones. */
export function resultForm({ picked, asked, failed }: BenchState, list: TeamList) {
  const saved = list.places ?? null;
  const teams = list.teams ?? [];
  // What was picked for other teams says nothing about these.
  const mine = picked?.version === list.version ? picked.places : undefined;
  const places: (number | null)[] = mine ?? saved ?? teams.map(() => null);
  const complete = places.filter((place) => place !== null);
  const all = complete.length === teams.length;
  const changed = all && !sameResult(complete, saved);
  const hint: TranslationKey = changed
    ? "activity:teams.result.saveHint"
    : all
      ? "activity:teams.result.shown"
      : teams.length === 2
        ? "activity:teams.result.chooseWinner"
        : "activity:teams.result.choosePlaces";
  return {
    saved,
    places,
    hint,
    /** What Save sends, when there is something new and every team has a place. */
    unsaved: changed ? complete : undefined,
    /** Nothing of what was picked is left to save, so from here on the server's answer counts. */
    settled: mine !== undefined && all && !changed,
    /** Not when only the answer got lost: the result is then as the host wanted it. */
    error: failed?.action === "result" && !sameResult(asked, saved) ? failed.key : undefined,
  };
}

/** How the place of a team, by its index, is said. */
export function placeText(places: readonly number[], team: number): TranslationKey {
  if (!isTied(places, team)) return "activity:teams.result.place";
  return places.length === 2 ? "activity:teams.result.draw" : "activity:teams.result.shared";
}
