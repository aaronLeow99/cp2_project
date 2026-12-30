// The host's requests with what they change in the cache, after the web's useTeamsActions.
import type { QueryClient } from "@tanstack/react-query";

import { NetworkError, SessionRequired } from "../../lib/errors";
import type { Arrangement, TeamList } from "../../lib/schemas";
import type { TeamsApi } from "./teams-api";
import { teamsBench } from "./teams-bench";

/** Also what a live event about the activity reads again (useActivityRealtime). */
export const teamsKey = (activityId: string) => ["teams", activityId] as const;

export function hostRequests(client: QueryClient, api: TeamsApi, activityId: string) {
  const queryKey = teamsKey(activityId);
  const bench = teamsBench(activityId);
  /** Whatever was refused, the page then shows what is true now: who is there, and whether teams are on. */
  const refused = async (cause: unknown): Promise<never> => {
    const read = Promise.all([queryKey, ["activity"]].map((key) => client.invalidateQueries({ queryKey: key })));
    // Without a connection that takes long too, and the host waits for the reason.
    if (!(cause instanceof NetworkError)) await read;
    throw cause;
  };
  /** The answer to a change is how the teams are now. */
  const keep = async (saved: TeamList) => {
    // An older answer that is still on its way must not come after this one.
    await client.cancelQueries({ queryKey });
    // Signed out meanwhile: nothing of it is for the next user.
    if (teamsBench(activityId) !== bench) throw new SessionRequired();
    client.setQueryData(queryKey, saved);
    return saved;
  };
  return {
    suggest: async (count: number) => {
      const suggestion = await api.suggest(activityId, count).catch(refused);
      // Somebody came or left since the last answer: read who is there before the teams show.
      if (suggestion.roster_token !== client.getQueryData<TeamList>(queryKey)?.roster_token) await client.refetchQueries({ queryKey });
      return suggestion;
    },
    confirm: async (made: Arrangement) => keep(await api.confirm(activityId, made).catch(refused)),
    result: async (version: number, places: number[] | null) => keep(await api.setResult(activityId, { version, places }).catch(refused)),
  };
}

export type HostRequests = ReturnType<typeof hostRequests>;
