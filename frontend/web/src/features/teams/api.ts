import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, browserMutation, type Schemas } from "../../lib/api";
import { AppError, errorKey } from "../../lib/errors";
import type { TranslationKey } from "../../lib/i18n";
import type { Arrangement, TeamList } from "../../lib/schemas";
import { activityKeys, type Activity } from "../activities/api";
import { isCurrentAccount, privateKey } from "../auth/session-cache";

/** Also what a live event about the activity refreshes (useActivityRealtime). */
export const teamsKey = (account: string, id: string) => privateKey(account, "teams", id);
const root = "/api/v1/activities/{activity_id}/teams";

const codes: Partial<Record<string, TranslationKey>> = {
  TEAMS_OUT_OF_DATE: "activity:teams.errors.outOfDate",
  TEAMS_TOO_FEW_PEOPLE: "activity:teams.errors.tooFewPeople",
  TEAMS_LOCKED: "activity:teams.errors.locked",
  TEAMS_RESULT_CLOSED: "activity:teams.errors.resultClosed",
  ACTIVITY_CANCELLED: "errors:rsvp.cancelled",
  RATE_LIMITED: "activity:teams.errors.tooManySuggestions",
};

/**
 * The teams of an activity as the viewer may see them, or null when they may not (a visitor, the
 * waitlist, an offer that has ended). It never has a level: the host finds those in the roster.
 */
export function useTeams(account: string, activity_id: string, enabled = true) {
  return useQuery({
    queryKey: teamsKey(account, activity_id),
    enabled,
    queryFn: async ({ signal }): Promise<TeamList | null> => {
      const { data, response } = await api.GET(root, { signal, params: { path: { activity_id } } });
      if ([401, 403, 404].includes(response.status)) return null;
      if (!data) throw new AppError("activity:teams.loadFailed");
      return data;
    },
  });
}

type Level = Schemas["RosterEntry"]["level"];

/**
 * The level of everybody in the roster by RSVP id, for the host alone (INV-29). It is under the
 * roster's key, so it follows joins and leaves as the roster does.
 */
export function useLevels(account: string, activity_id: string, enabled: boolean) {
  return useQuery({
    queryKey: privateKey(account, "roster", activity_id, "levels"),
    enabled,
    queryFn: async ({ signal }): Promise<Partial<Record<string, Level>>> => {
      const levels: Partial<Record<string, Level>> = {};
      let cursor: string | undefined;
      do {
        const { data } = await api.GET("/api/v1/activities/{activity_id}/rsvps", {
          signal,
          params: { path: { activity_id }, query: { cursor, limit: 100 } },
        });
        if (!data) throw new AppError("activity:teams.levelsFailed");
        for (const { id, level } of data.items) levels[id] = level;
        cursor = data.next_cursor ?? undefined;
      } while (cursor);
      return levels;
    },
  });
}

/** Ask for a suggestion, confirm teams and set their result, for the host. */
export function useTeamsActions(
  account: string,
  { id: activity_id, public_slug }: Pick<Activity, "id" | "public_slug">,
) {
  const client = useQueryClient();
  const queryKey = teamsKey(account, activity_id);
  const params = { path: { activity_id } };
  type Answer<T> = { data?: T; error?: Schemas["ErrorEnvelope"]; response: Response };
  const send = async <T>(
    request: (headers: Record<string, string>) => Promise<Answer<T>>,
    unavailable: TranslationKey = "activity:manage.failed",
    own: typeof codes = {},
  ) => {
    const { data, error, response } = await browserMutation((headers) => {
      if (!isCurrentAccount(client, account)) throw new AppError("activity:manage.failed");
      return request(headers);
    });
    if (data !== undefined) return data;
    throw new AppError(
      response.status === 503
        ? unavailable
        : ({ ...codes, ...own }[error?.error.code ?? ""] ?? "activity:manage.failed"),
    );
  };
  /** The answer to a change is how the teams are now. */
  const keep = async (saved: TeamList) => {
    // An older answer that is still on its way must not come after this one.
    await client.cancelQueries({ queryKey });
    if (isCurrentAccount(client, account)) client.setQueryData(queryKey, saved);
    return saved;
  };
  // Whatever was refused, the page shows what is true now: who is there, and whether teams are on.
  const onError = () =>
    Promise.all([
      client.invalidateQueries({ queryKey }),
      client.invalidateQueries({
        queryKey: privateKey(account, ...activityKeys.detail(public_slug)),
      }),
    ]);

  const suggest = useMutation({
    mutationFn: async (team_count: number) => {
      const suggestion = await send(
        (headers) => api.POST(`${root}/suggestion`, { headers, params, body: { team_count } }),
        "activity:teams.errors.unavailable",
      );
      // Somebody came or left since the last answer: read who is there before the teams show.
      if (suggestion.roster_token !== client.getQueryData<TeamList>(queryKey)?.roster_token)
        await client.refetchQueries({ queryKey });
      return suggestion;
    },
    onError,
  });
  const confirm = useMutation({
    mutationFn: async ({ version, rosterToken, teams }: Arrangement) =>
      keep(
        await send((headers) =>
          api.PUT(root, { headers, params, body: { version, roster_token: rosterToken, teams } }),
        ),
      ),
    onError,
  });
  /** A place for each team, or null to clear the result. */
  const result = useMutation({
    mutationFn: async (body: Schemas["SetResult"]) =>
      keep(
        await send(
          (headers) => api.PUT(`${root}/result`, { headers, params, body }),
          "activity:manage.failed",
          { TEAMS_OUT_OF_DATE: "activity:teams.errors.resultOutOfDate" },
        ),
      ),
    onError,
  });
  return { suggest, confirm, result };
}

export const teamsError = (cause: unknown) => errorKey(cause, "activity:manage.failed");
