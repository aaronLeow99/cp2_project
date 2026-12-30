import { useQuery } from "@tanstack/react-query";
import { api, browserMutation, type Schemas } from "../../lib/api";
import { privateKey } from "../auth/session-cache";
import { AppError } from "../../lib/errors";
import type { TranslationKey } from "../../lib/i18n";

export type Activity = Schemas["ActivityView"];
export type Venue = Schemas["VenueSuggestion"];
/** `address_conflict`: this name is already saved in the area, with the address in the answer. */
export type SavedVenue = Schemas["VenueCreated"];

export const venueKeys = {
  area: (user: string, area: string) => privateKey(user, "venues", area),
  search: (user: string, q: string) => privateKey(user, "venues", "search", q),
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

/** The draft says something else on the server than the host has just seen, so nothing is published. */
export class DraftChanged extends CreateFailure {
  constructor() {
    super("errors:rsvp.stale", "STALE_ACTIVITY_VERSION");
    this.name = "DraftChanged";
  }
}

const KEYS: Record<string, TranslationKey> = {
  EMAIL_NOT_VERIFIED: "activity:create.verify",
  ACTIVITY_NOT_FOUND: "activity:create.venueError",
  RSVP_TIME_CONFLICT: "activity:create.overlapJoining",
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

/**
 * Sends one request and turns any failure into a CreateFailure. `limited` is what to say when the
 * account has created too many of these in an hour (429).
 */
async function send<T>(
  request: () => Promise<Answer<T>>,
  limited: TranslationKey = "activity:create.failed",
): Promise<T> {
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
  if (response.status === 429) throw new CreateFailure(limited, code);
  throw new CreateFailure((code && KEYS[code]) || "activity:create.failed", code);
}

/**
 * The venues this person can use, in every area: all of them, or those with `q` in the name or the
 * address. The last answer stays until the next one is there.
 */
export function useVenueSearch(user: string, q: string) {
  return useQuery({
    queryKey: venueKeys.search(user, q),
    enabled: Boolean(user),
    staleTime: 60_000,
    placeholderData: (previous: Venue[] | undefined, before) =>
      before?.queryKey[1] === user ? previous : undefined,
    queryFn: async ({ signal }): Promise<Venue[]> => {
      const { data } = await api.GET("/api/v1/venues", {
        params: { query: { q: q || undefined } },
        signal,
      });
      if (!data) throw new AppError("activity:create.venuesFailed");
      return data;
    },
  });
}

/** Venue suggestions in an area, optionally restricted to the user's own venues. */
export function useVenues(user: string, area: string, ownedOnly = false) {
  const areaKey = venueKeys.area(user, area);
  return useQuery({
    queryKey: ownedOnly ? [...areaKey, "owned"] : areaKey,
    enabled: Boolean(user && area),
    staleTime: ownedOnly ? 0 : 60_000,
    refetchOnMount: ownedOnly ? "always" : true,
    queryFn: async ({ signal }) => {
      const { data } = await api.GET("/api/v1/venues", {
        params: { query: { area_id: area, owned_only: ownedOnly || undefined } },
        signal,
      });
      if (!data) throw new AppError("activity:create.venuesFailed");
      return data;
    },
  });
}

/**
 * Returns the user's venue with this name in the area, or a new one (owner decision 1). The host
 * decides about an `address_conflict` before anything uses the venue.
 */
export function createVenue(
  body: Schemas["VenueCreate"],
  canSend?: () => boolean,
): Promise<SavedVenue> {
  return browserMutation((headers) => {
    if (canSend && !canSend()) throw new CreateFailure("activity:create.failed");
    return send(() => api.POST("/api/v1/venues", { headers, body }), "activity:create.placesLimit");
  });
}

export function createDraft(body: Schemas["ActivityCreate"], key: string): Promise<Activity> {
  return browserMutation((headers) =>
    send(
      () =>
        api.POST("/api/v1/activities", { headers: { ...headers, "Idempotency-Key": key }, body }),
      "activity:create.activitiesLimit",
    ),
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

/** The activity as it is now, to settle a request that got no clear answer. */
export function readActivity(id: string, signal?: AbortSignal): Promise<Activity> {
  return send(() =>
    api.GET("/api/v1/activities/{activity_id}", { signal, params: { path: { activity_id: id } } }),
  );
}
