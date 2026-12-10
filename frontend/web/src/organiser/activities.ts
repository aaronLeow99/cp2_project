import { createApiClient, type components } from "@gatherx/api-client";
import { browserMutation, restoreSession } from "../session";

type Schemas = components["schemas"];
export type Activity = Schemas["ActivityView"];
export type CreateActivity = Schemas["ActivityCreate"];
export type ActivityPatch = Schemas["ActivityPatch"];
export type Venue = Schemas["VenueView"];
export type AttendanceEntry = Schemas["AttendanceEntry"];
export type AttendanceUpdate = Schemas["VerifyAttendance"] | Schemas["MarkRemainingPresent"];

const api = createApiClient(window.location.origin);

type Result<T> = { data?: T; error?: Schemas["ErrorEnvelope"]; response: Response };

export class ActivityRequestError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function request<T>(send: () => Promise<Result<T>>): Promise<T> {
  let result = await send();
  if (result.response.status === 401 && (await restoreSession())) result = await send();
  if (!result.data) {
    if (result.response.status === 401) {
      throw new ActivityRequestError("Your session has ended. Sign in again.", "AUTH_REQUIRED");
    }
    const error = result.error?.error;
    throw new ActivityRequestError(error?.message ?? "The activity request failed.", error?.code);
  }
  return result.data;
}

export function listActivities(cursor: string | null, signal: AbortSignal) {
  return request<Schemas["ActivityPage"]>(() =>
    api.GET("/api/v1/activities", {
      params: { query: { mine: true, cursor: cursor ?? undefined } },
      signal,
    }),
  );
}

export function getActivity(id: string): Promise<Activity> {
  return request(() =>
    api.GET("/api/v1/activities/{activity_id}", {
      params: { path: { activity_id: id } },
    }),
  );
}

export function listRoster(id: string, cursor: string | null, signal: AbortSignal) {
  return request<Schemas["RosterPage"]>(() =>
    api.GET("/api/v1/activities/{activity_id}/rsvps", {
      params: { path: { activity_id: id }, query: { cursor: cursor ?? undefined } },
      signal,
    }),
  );
}

export function listAttendance(id: string, cursor: string | null, signal: AbortSignal) {
  return request(() =>
    api.GET("/api/v1/activities/{activity_id}/attendance", {
      params: { path: { activity_id: id }, query: { cursor: cursor ?? undefined } },
      signal,
    }),
  );
}

export function verifyAttendance(id: string, body: AttendanceUpdate) {
  return request(() =>
    browserMutation((headers) =>
      api.PUT("/api/v1/activities/{activity_id}/attendance", {
        params: { path: { activity_id: id } },
        body,
        headers,
      }),
    ),
  );
}

export function createActivity(body: CreateActivity): Promise<Activity> {
  return request(() =>
    browserMutation((headers) =>
      api.POST("/api/v1/activities", {
        body,
        headers,
      }),
    ),
  );
}

export function editActivity(id: string, body: ActivityPatch): Promise<Activity> {
  return request(() =>
    browserMutation((headers) =>
      api.PATCH("/api/v1/activities/{activity_id}", {
        params: { path: { activity_id: id } },
        body,
        headers,
      }),
    ),
  );
}

export function changeStatus(activity: Activity, action: "publish" | "cancel"): Promise<Activity> {
  const path =
    action === "publish"
      ? "/api/v1/activities/{activity_id}/publish"
      : "/api/v1/activities/{activity_id}/cancel";
  return request(() =>
    browserMutation((headers) =>
      api.POST(path, {
        params: { path: { activity_id: activity.id } },
        body: { version: activity.version },
        headers,
      }),
    ),
  );
}
