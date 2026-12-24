// The requests behind Create and Edit, after the web's features/create/api.ts.
import type { components } from "@gatherx/api-client";
import { apiErrorCode } from "@gatherx/i18n/api-errors";
import { useQuery } from "@tanstack/react-query";

import { AppError, NetworkError, type TranslationKey } from "../../lib/errors";
import { newId } from "../../lib/uuid";
import { api, authorized, type Auth, type Result } from "../auth/authorized";
import { CreateFailure } from "./failure";
import type { CreateRequests } from "./publish";

export type Venue = components["schemas"]["VenueSuggestion"];

export const venuesKey = ["venues"] as const;

const KEYS: Record<string, TranslationKey> = {
  EMAIL_NOT_VERIFIED: "activity:create.verify",
  ACTIVITY_NOT_FOUND: "activity:create.venueError",
  RSVP_TIME_CONFLICT: "activity:create.overlap",
};

/** Sends one request; every failure is a CreateFailure, except a lost session. */
async function send<T>(operation: (auth: Auth) => Promise<Result<T>>): Promise<T> {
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
  throw new CreateFailure((code && KEYS[code]) || "activity:create.failed", code);
}

export const createRequests: CreateRequests = {
  /** Returns the user's venue with this name in the area, or a new one. */
  createVenue: (body) => send((auth) => api.POST("/api/v1/venues", { body, ...auth })),
  createDraft: (body, key) => send((auth) => api.POST("/api/v1/activities", { params: { header: { "Idempotency-Key": key } }, body, ...auth })),
  publishDraft: (id, version, hostPlays) =>
    send((auth) => api.POST("/api/v1/activities/{activity_id}/publish", { params: { path: { activity_id: id } }, body: { version, host_plays: hostPlays }, ...auth })),
  readActivity: (id) => send((auth) => api.GET("/api/v1/activities/{activity_id}", { params: { path: { activity_id: id } }, ...auth })),
  newKey: newId,
};

export async function listVenues(areaId: string, signal?: AbortSignal): Promise<Venue[]> {
  const { data } = await authorized((auth) => api.GET("/api/v1/venues", { params: { query: { area_id: areaId } }, ...auth }), signal);
  if (!data) throw new AppError("activity:create.venuesFailed");
  return data;
}

/** The user's venues in an area, suggested while they type. */
export function useVenues(areaId: string) {
  return useQuery({
    queryKey: [...venuesKey, areaId],
    enabled: areaId !== "",
    staleTime: 60_000,
    queryFn: ({ signal }) => listVenues(areaId, signal),
  });
}
