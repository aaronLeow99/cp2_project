// The requests behind Create and Edit, after the web's features/create/api.ts.
import type { components } from "@gatherx/api-client";
import { apiErrorCode } from "@gatherx/i18n/api-errors";
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { AppError, NetworkError, type TranslationKey } from "../../lib/errors";
import { newId } from "../../lib/uuid";
import { api, authorized, type Auth, type Result } from "../auth/authorized";
import { CreateFailure } from "./failure";
import type { CreateRequests } from "./publish";

export type Venue = components["schemas"]["VenueSuggestion"];
export type Tag = components["schemas"]["TagView"];

export const venuesKey = ["venues"] as const;

const KEYS: Record<string, TranslationKey> = {
  EMAIL_NOT_VERIFIED: "activity:create.verify",
  ACTIVITY_NOT_FOUND: "activity:create.venueError",
  RSVP_TIME_CONFLICT: "activity:create.overlapJoining",
};

/**
 * Sends one request; every failure is a CreateFailure, except a lost session. `limited` is what to
 * say when the account has made too many of these in an hour (429).
 */
async function send<T>(operation: (auth: Auth) => Promise<Result<T>>, limited: TranslationKey = "activity:create.failed"): Promise<T> {
  let answer: Result<T>;
  try {
    answer = await authorized(operation);
  } catch (cause) {
    if (cause instanceof NetworkError) throw new CreateFailure("activity:create.failed", undefined, true);
    throw cause;
  }
  const { data, error, response } = answer;
  if (data !== undefined) return data;
  if (response.status >= 500) throw new CreateFailure("activity:create.failed", undefined, true);
  const code = apiErrorCode(error);
  if (response.status === 429) throw new CreateFailure(limited, code);
  throw new CreateFailure((code && KEYS[code]) || "activity:create.failed", code);
}

export const createRequests: CreateRequests = {
  /** Returns the user's venue with this name in the area, or a new one. The host decides about an `address_conflict` before anything uses it. */
  createVenue: (body) => send((auth) => api.POST("/api/v1/venues", { body, ...auth }), "activity:create.placesLimit"),
  createDraft: (body, key) =>
    send((auth) => api.POST("/api/v1/activities", { params: { header: { "Idempotency-Key": key } }, body, ...auth }), "activity:create.activitiesLimit"),
  publishDraft: (id, version, hostPlays) =>
    send((auth) => api.POST("/api/v1/activities/{activity_id}/publish", { params: { path: { activity_id: id } }, body: { version, host_plays: hostPlays }, ...auth })),
  readActivity: (id) => send((auth) => api.GET("/api/v1/activities/{activity_id}", { params: { path: { activity_id: id } }, ...auth })),
  newKey: newId,
};

export async function listVenues(query: { area_id?: string; q?: string }, signal?: AbortSignal): Promise<Venue[]> {
  const { data } = await authorized((auth) => api.GET("/api/v1/venues", { params: { query }, ...auth }), signal);
  if (!data) throw new AppError("activity:create.venuesFailed");
  return data;
}

/**
 * The places this person can use, in every area: all of them, or those with `q` in the name or the
 * address. The last answer stays until the next one is there.
 */
export function useVenueSearch(q: string, enabled: boolean) {
  return useQuery({
    queryKey: [...venuesKey, "search", q],
    enabled,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => listVenues(q ? { q } : {}, signal),
  });
}

/** The tag catalogue. Only the forms need it, so it is read once someone opens the tags. */
export function useTagCatalogue(enabled: boolean) {
  return useQuery({
    queryKey: ["activity-tags"],
    enabled,
    staleTime: 3_600_000,
    queryFn: async ({ signal }): Promise<Tag[]> => {
      const { data } = await authorized((auth) => api.GET("/api/v1/activity-tags", { ...auth }), signal);
      if (!data) throw new AppError("activity:create.tagsFailed");
      return data;
    },
  });
}
