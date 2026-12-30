// The requests about an activity's teams (ADR 0030), after the web's features/teams/api.ts. No React
// Native APIs, so tests/mobile/teams.test.mjs can run them.
import type { components, createApiClient } from "@gatherx/api-client";
import { apiErrorCode } from "@gatherx/i18n/api-errors";

import { AppError, type TranslationKey } from "../../lib/errors";
import type { Arrangement, TeamList } from "../../lib/schemas";
import type { Auth, Result } from "../auth/authorized";

type Schemas = components["schemas"];
type Api = ReturnType<typeof createApiClient>;
type Authorized = <T>(operation: (auth: Auth) => Promise<Result<T>>, signal?: AbortSignal) => Promise<Result<T>>;
/** The level of a booking by RSVP id. For the host alone (INV-29). */
export type Levels = Partial<Record<string, Schemas["RosterEntry"]["level"]>>;

const ROOT = "/api/v1/activities/{activity_id}/teams";

const CODES: Partial<Record<string, TranslationKey>> = {
  TEAMS_OUT_OF_DATE: "activity:teams.errors.outOfDate",
  TEAMS_TOO_FEW_PEOPLE: "activity:teams.errors.tooFewPeople",
  TEAMS_LOCKED: "activity:teams.errors.locked",
  TEAMS_RESULT_CLOSED: "activity:teams.errors.resultClosed",
  ACTIVITY_CANCELLED: "errors:rsvp.cancelled",
  RATE_LIMITED: "activity:teams.errors.tooManySuggestions",
};

function answered<T>({ data, error, response }: Result<T>, unavailable: TranslationKey, own: typeof CODES = {}): T {
  if (data !== undefined) return data;
  throw new AppError(response.status === 503 ? unavailable : ({ ...CODES, ...own }[apiErrorCode(error) ?? ""] ?? "activity:manage.failed"));
}

export const createTeamsApi = (api: Api, authorized: Authorized) => ({
  /** The teams as this viewer may see them, or null when they may not, such as after an offer has ended. */
  async read(activity_id: string, signal?: AbortSignal): Promise<TeamList | null> {
    const { data, response } = await authorized((auth) => api.GET(ROOT, { params: { path: { activity_id } }, ...auth }), signal);
    if (response.status === 403 || response.status === 404) return null;
    if (!data) throw new AppError("activity:teams.loadFailed");
    return data;
  },
  /** From the whole roster: the teams themselves never carry a level. */
  async levels(activity_id: string, signal?: AbortSignal): Promise<Levels> {
    const levels: Levels = {};
    let cursor: string | undefined;
    do {
      const query = { cursor, limit: 100 };
      const { data } = await authorized((auth) => api.GET("/api/v1/activities/{activity_id}/rsvps", { params: { path: { activity_id }, query }, ...auth }), signal);
      if (!data) throw new AppError("activity:teams.levelsFailed");
      for (const { id, level } of data.items) levels[id] = level;
      cursor = data.next_cursor ?? undefined;
    } while (cursor);
    return levels;
  },
  /** Nothing is saved by it. At most 30 in 10 minutes. */
  async suggest(activity_id: string, team_count: number): Promise<Schemas["TeamSuggestion"]> {
    const answer = await authorized((auth) => api.POST(`${ROOT}/suggestion`, { params: { path: { activity_id } }, body: { team_count }, ...auth }));
    return answered(answer, "activity:teams.errors.unavailable");
  },
  async confirm(activity_id: string, { version, rosterToken: roster_token, teams }: Arrangement): Promise<TeamList> {
    const answer = await authorized((auth) => api.PUT(ROOT, { params: { path: { activity_id } }, body: { version, roster_token, teams }, ...auth }));
    return answered(answer, "activity:manage.failed");
  },
  /** A place for each team, or null to clear the result. */
  async setResult(activity_id: string, body: Schemas["SetResult"]): Promise<TeamList> {
    const answer = await authorized((auth) => api.PUT(`${ROOT}/result`, { params: { path: { activity_id } }, body, ...auth }));
    return answered(answer, "activity:manage.failed", { TEAMS_OUT_OF_DATE: "activity:teams.errors.resultOutOfDate" });
  },
});

export type TeamsApi = ReturnType<typeof createTeamsApi>;
