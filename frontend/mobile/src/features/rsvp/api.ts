import { createApiClient, type components } from "@gatherx/api-client";
import { apiErrorCode, rsvpErrorKeys } from "@gatherx/i18n/api-errors";

import { AppError } from "../../lib/errors";
import { apiUrl, mobileSession } from "../auth/session";
import { request } from "../auth/transport";

type Schemas = components["schemas"];
export type Rsvp = Schemas["RsvpView"];
type Result<T> = { data?: T; error?: Schemas["ErrorEnvelope"]; response: Response };
const api = createApiClient(apiUrl);

async function send<T>(
  operation: (headers: Record<string, string>, signal: AbortSignal) => Promise<Result<T>>,
  signal?: AbortSignal,
): Promise<T> {
  const result = await mobileSession.withAccessToken((token) => request(
    (active) => operation({ Authorization: `Bearer ${token}` }, active), signal,
  ));
  if (!result.data) {
    const code = apiErrorCode(result.error);
    throw new AppError((code && rsvpErrorKeys[code]) || "errors:rsvp.failed");
  }
  return result.data;
}

export function listRsvps(cursor?: string, activityId?: string, signal?: AbortSignal) {
  return send<Schemas["PersonalRsvpPage"]>((headers, active) => api.GET("/api/v1/users/me/rsvps", {
    params: { query: { activity_id: activityId, cursor } }, headers, credentials: "omit", signal: active,
  }), signal);
}

export function joinActivity(activityId: string, version: number, previousVersion: number) {
  return send<Rsvp>((headers, signal) => api.POST("/api/v1/activities/{activity_id}/rsvps", {
    params: { path: { activity_id: activityId }, header: {
      "Idempotency-Key": `join:${activityId}:${version}:${previousVersion}`,
    } }, body: { version }, headers, credentials: "omit", signal,
  }));
}

export function changeRsvp(rsvp: Rsvp, action: "accept" | "cancel") {
  const params = { path: { rsvp_id: rsvp.id } };
  const body = { version: rsvp.version };
  return send<Rsvp>((headers, signal) => action === "accept"
    ? api.POST("/api/v1/rsvps/{rsvp_id}/accept", {
      params: { ...params, header: { "Idempotency-Key": `accept:${rsvp.id}:${rsvp.version}` } },
      body, headers, credentials: "omit", signal,
    })
    : api.POST("/api/v1/rsvps/{rsvp_id}/cancel", { params, body, headers, credentials: "omit", signal }));
}
