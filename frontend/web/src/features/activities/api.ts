import { useQuery } from "@tanstack/react-query";
import { api, browserMutation, restoreSession, type Schemas } from "../../lib/api";

export type Activity = Schemas["ActivityView"];
export type CreateActivity = Schemas["ActivityCreate"];
export type ActivityPatch = Schemas["ActivityPatch"];
export type Venue = Schemas["VenueView"];
export type Category = Schemas["CategoryView"];
export type AttendanceEntry = Schemas["AttendanceEntry"];
export type AttendanceUpdate = Schemas["VerifyAttendance"] | Schemas["MarkRemainingPresent"];

type Result<T> = { data?: T; error?: Schemas["ErrorEnvelope"]; response: Response };

/** Query keys for the organiser console. Each list key is a prefix of its per-item keys. */
export const activityKeys = {
  profile: ["organiser-profile"] as const,
  allActivities: ["organiser-activities"] as const,
  activities: (organiserId: string) => ["organiser-activities", organiserId] as const,
  allRosters: ["organiser-roster"] as const,
  roster: (organiserId: string, activityId: string) =>
    ["organiser-roster", organiserId, activityId] as const,
  allAttendance: ["organiser-attendance"] as const,
  attendance: (organiserId: string, activityId: string) =>
    ["organiser-attendance", organiserId, activityId] as const,
  categories: ["categories"] as const,
};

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

/** All active categories in display order (GET /api/v1/categories, public and cacheable). */
export async function listCategories(signal: AbortSignal): Promise<Category[]> {
  return (await request(() => api.GET("/api/v1/categories", { signal }))).items;
}

/** Categories from the API; the server caches them for an hour, so the client does too. */
export function useCategories() {
  return useQuery({
    queryKey: activityKeys.categories,
    queryFn: ({ signal }) => listCategories(signal),
    staleTime: 60 * 60_000,
  });
}
