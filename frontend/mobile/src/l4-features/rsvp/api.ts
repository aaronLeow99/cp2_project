import { createApiClient, type components } from "@gatherx/api-client";
import { apiErrorCode, rsvpErrorKeys } from "@gatherx/i18n/api-errors";

import { AppError, NetworkError, type TranslationKey } from "../../lib/errors";
import type { RsvpLevel } from "../../lib/activity-facts";
import { apiUrl, mobileSession } from "../auth/session";
import { request } from "../auth/transport";
import type { JoinAttribution } from "./attribution";
import { RsvpFailure } from "./failure";

type Schemas = components["schemas"];
export type RsvpView = Schemas["RsvpView"];
export type PersonalRsvp = Schemas["PersonalRsvp"];
export type ReminderOffset = Schemas["ReminderSelection"]["offsets"][number];
type Result<T> = { data?: T; error?: unknown; response: Response };
type Auth = { headers: { Authorization: string }; credentials: "omit"; signal: AbortSignal };
const api = createApiClient(apiUrl);

function authorized<T>(operation: (auth: Auth) => Promise<Result<T>>, signal?: AbortSignal): Promise<Result<T>> {
  return mobileSession.withAccessToken((token) =>
    request((active) => operation({ headers: { Authorization: `Bearer ${token}` }, credentials: "omit", signal: active }), signal),
  );
}

/** A change of the viewer's place; every failure is an `RsvpFailure`, except a lost session. */
async function change<T>(operation: (auth: Auth) => Promise<Result<T>>, notFound?: TranslationKey): Promise<T> {
  let answer: Result<T>;
  try {
    answer = await authorized(operation);
  } catch (cause) {
    if (cause instanceof NetworkError) throw new RsvpFailure("errors:network.unreachable", undefined, true);
    throw cause;
  }
  const { data, error, response } = answer;
  if (data !== undefined) return data;
  if (response.status >= 500) throw new RsvpFailure("errors:rsvp.failed", undefined, true);
  const code = apiErrorCode(error);
  const key = response.status === 404 && code === "ACTIVITY_NOT_FOUND" ? notFound : undefined;
  throw new RsvpFailure(key ?? ((code && rsvpErrorKeys[code]) || "errors:rsvp.failed"), code);
}

/** The user's RSVPs, newest first, one page at a time. */
export async function listRsvps(cursor?: string, signal?: AbortSignal): Promise<Schemas["PersonalRsvpPage"]> {
  const { data } = await authorized((auth) => api.GET("/api/v1/users/me/rsvps", { params: { query: { cursor } }, ...auth }), signal);
  if (!data) throw new AppError("errors:rsvp.failed");
  return data;
}

/** The user's active RSVPs that have not started yet, soonest first. */
export async function listUpcomingRsvps(limit: number, signal?: AbortSignal): Promise<PersonalRsvp[]> {
  const { data } = await authorized(
    (auth) => api.GET("/api/v1/users/me/rsvps", { params: { query: { upcoming: true, limit } }, ...auth }),
    signal,
  );
  if (!data) throw new AppError("errors:home.nextFailed");
  return data.items;
}

/** The viewer's own RSVP for one activity, whatever its status (null when there is none). */
export async function readOwnRsvp(activityId: string, signal?: AbortSignal): Promise<PersonalRsvp | null> {
  const { data } = await authorized(
    (auth) => api.GET("/api/v1/users/me/rsvps", { params: { query: { activity_id: activityId } }, ...auth }),
    signal,
  );
  if (!data) throw new AppError("errors:rsvp.checkPlace");
  return data.items[0] ?? null;
}

/**
 * Joins the activity, or its waitlist when it is full (the server decides). `version` is the
 * activity's; `key` is the attempt's idempotency key. `level` is the participant's own, sent only
 * where the category asks for one (ADR 0026).
 */
export function joinActivity(activityId: string, version: number, key: string, attribution: JoinAttribution, level: RsvpLevel | null) {
  return change<RsvpView>(
    (auth) =>
      api.POST("/api/v1/activities/{activity_id}/rsvps", {
        params: { path: { activity_id: activityId }, header: { "Idempotency-Key": key } },
        body: { version, source: attribution.source, impression_id: attribution.impressionId ?? null, ...(level ? { level } : {}) },
        ...auth,
      }),
    "errors:rsvp.joinUnavailable",
  );
}

/** Takes the place a waitlist offer holds. `version` is the RSVP's. */
export function acceptOffer(rsvpId: string, version: number, key: string) {
  return change<RsvpView>((auth) =>
    api.POST("/api/v1/rsvps/{rsvp_id}/accept", {
      params: { path: { rsvp_id: rsvpId }, header: { "Idempotency-Key": key } },
      body: { version },
      ...auth,
    }),
  );
}

/** Changes the participant's own level until the start; the host is not told (ADR 0026). */
export function changeLevel(rsvpId: string, level: RsvpLevel) {
  return change<RsvpView>((auth) => api.PUT("/api/v1/rsvps/{rsvp_id}/level", { params: { path: { rsvp_id: rsvpId } }, body: { level }, ...auth }));
}

/** Leaves the activity or the waitlist, or declines an offer. `version` is the RSVP's. */
export function cancelRsvp(rsvpId: string, version: number) {
  return change<RsvpView>((auth) => api.POST("/api/v1/rsvps/{rsvp_id}/cancel", { params: { path: { rsvp_id: rsvpId } }, body: { version }, ...auth }));
}

export async function saveReminders(rsvpId: string, offsets: ReminderOffset[]): Promise<ReminderOffset[]> {
  const { data } = await authorized((auth) =>
    api.PUT("/api/v1/rsvps/{rsvp_id}/reminders", { params: { path: { rsvp_id: rsvpId } }, body: { offsets }, ...auth }),
  );
  if (!data) throw new AppError("notifications:reminders.saveFailed");
  return data.offsets;
}
