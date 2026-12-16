import { useQuery } from "@tanstack/react-query";
import { api, browserMutation, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";
import type { TranslationKey } from "../../lib/i18n";

export type Activity = Schemas["ActivityView"];
export type Venue = Schemas["VenueSuggestion"];

export const venueKeys = {
  area: (user: string, area: string) => ["venues", user, area] as const,
};

/**
 * A failed create or publish request. `code` is the API error code, when there was an answer.
 * `uncertain` means no clear answer came back (network failure or a 5xx): the request may have
 * been applied, so the page checks before it sends it again (T-W3.01 plan, milestone 4).
 */
export class CreateFailure extends AppError {
  constructor(
    key: TranslationKey,
    readonly code?: string,
    readonly uncertain = false,
  ) {
    super(key);
    this.name = "CreateFailure";
  }
}

const KEYS: Record<string, TranslationKey> = {
  EMAIL_NOT_VERIFIED: "activity:create.verify",
  ACTIVITY_NOT_FOUND: "activity:create.venueError",
  RSVP_TIME_CONFLICT: "activity:create.overlap",
};

type Answer<T> = { data?: T; error?: unknown; response: Response };

/** The API error code of a failed answer (core/errors.py shape), if it has one. */
function codeOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("error" in error)) return undefined;
  const inner = (error as { error: unknown }).error;
  if (typeof inner !== "object" || inner === null || !("code" in inner)) return undefined;
  const code = (inner as { code: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

/** Sends one request and turns any failure into a CreateFailure. */
async function send<T>(request: () => Promise<Answer<T>>): Promise<T> {
  let answer: Answer<T>;
  try {
    answer = await request();
  } catch {
    throw new CreateFailure("activity:create.failed", undefined, true);
  }
  const { data, error, response } = answer;
  if (data !== undefined) return data;
  if (response.status >= 500) throw new CreateFailure("activity:create.failed", undefined, true);
  const code = codeOf(error);
  throw new CreateFailure((code && KEYS[code]) || "activity:create.failed", code);
}

/** The user's venues in an area: created by them or used in an activity they hosted or joined. */
export function useVenues(user: string, area: string) {
  return useQuery({
    queryKey: venueKeys.area(user, area),
    enabled: Boolean(user && area),
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await api.GET("/api/v1/venues", { params: { query: { area_id: area } } });
      if (!data) throw new AppError("activity:create.venuesFailed");
      return data;
    },
  });
}

/** Returns the user's venue with this name in the area, or a new one (owner decision 1). */
export function createVenue(body: Schemas["VenueCreate"]): Promise<Venue> {
  return browserMutation((headers) => send(() => api.POST("/api/v1/venues", { headers, body })));
}

export function createDraft(body: Schemas["ActivityCreate"]): Promise<Activity> {
  return browserMutation((headers) =>
    send(() => api.POST("/api/v1/activities", { headers, body })),
  );
}

export function publishDraft(id: string, version: number, hostPlays: boolean): Promise<Activity> {
  return browserMutation((headers) =>
    send(() =>
      api.POST("/api/v1/activities/{activity_id}/publish", {
        headers,
        params: { path: { activity_id: id } },
        body: { version, host_plays: hostPlays },
      }),
    ),
  );
}

/** The activity as it is now, to settle a publish that got no clear answer. */
export function readActivity(id: string): Promise<Activity> {
  return send(() =>
    api.GET("/api/v1/activities/{activity_id}", { params: { path: { activity_id: id } } }),
  );
}

/**
 * The user's drafts with this title. After a create got no clear answer, the page offers these
 * instead of creating a second copy.
 */
export async function matchingDrafts(title: string): Promise<Activity[]> {
  const page = await send(() =>
    api.GET("/api/v1/activities", { params: { query: { mine: true, limit: 50 } } }),
  );
  const wanted = title.trim().toLowerCase();
  return page.items.filter(
    (item) => item.status === "draft" && item.title.trim().toLowerCase() === wanted,
  );
}
