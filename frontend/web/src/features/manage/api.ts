import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { api, browserMutation, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";
import { isCurrentAccount, privateKey } from "../auth/session-cache";
import { createVenue } from "../create/api";
import {
  activityKeys,
  listActivities,
  type Activity,
  type ActivityFilters,
} from "../activities/api";

export type AttendanceEntry = Schemas["AttendanceEntry"];
export type AttendanceUpdate = Schemas["VerifyAttendance"] | Schemas["MarkRemainingPresent"];
export type RosterEntry = Schemas["RosterEntry"];
export type ActivityPatch = Schemas["ActivityPatch"];

const keys = {
  hosted: ["hosted"] as const,
  roster: (id: string) => ["roster", id] as const,
  attendance: (id: string) => ["attendance", id] as const,
};

const codes = {
  ACTIVITY_VISIBILITY_CANNOT_NARROW: "activity:invites.widenOnly",
  STALE_ACTIVITY_VERSION: "activity:manage.stale",
  STALE_ATTENDANCE_VERSION: "activity:manage.staleAttendance",
  ACTIVITY_FEE_INCREASE: "activity:manage.noFeeIncrease",
  CAPACITY_BELOW_CONFIRMED: "activity:manage.capacity",
  CAPACITY_BELOW_OCCUPIED: "activity:manage.capacity",
  WAITLIST_FULL: "activity:manage.capacity",
  ACTIVITY_CANCELLATION_NOT_ALLOWED: "activity:manage.cancelBlocked",
  ATTENDANCE_VERIFICATION_CLOSED: "activity:manage.attendanceClosed",
  RSVP_INVALID_TRANSITION: "activity:manage.staleRoster",
} as const;

export class ManagementError extends AppError {
  constructor(readonly code: string | undefined) {
    super(codes[code as keyof typeof codes] ?? "activity:manage.failed");
  }
}

type Answer<T> = { data?: T; error?: Schemas["ErrorEnvelope"] };
function unwrap<T>({ data, error }: Answer<T>): T {
  if (data !== undefined) return data;
  throw new ManagementError(error?.error.code);
}

export function useHosted(account: string, bounds: Pick<ActivityFilters, "from_at" | "until_at">) {
  return useInfiniteQuery({
    queryKey: privateKey(account, ...keys.hosted, bounds),
    queryFn: ({ pageParam, signal }) =>
      listActivities({ mine: true, ...bounds }, 20, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

export function useRoster(account: string, activity_id: string) {
  return useInfiniteQuery({
    queryKey: privateKey(account, ...keys.roster(activity_id)),
    queryFn: async ({ pageParam }) =>
      unwrap(
        await api.GET("/api/v1/activities/{activity_id}/rsvps", {
          params: { path: { activity_id }, query: { cursor: pageParam } },
        }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

export function useAttendance(account: string, activity_id: string) {
  return useInfiniteQuery({
    queryKey: privateKey(account, ...keys.attendance(activity_id)),
    queryFn: async ({ pageParam }) =>
      unwrap(
        await api.GET("/api/v1/activities/{activity_id}/attendance", {
          params: { path: { activity_id }, query: { cursor: pageParam } },
        }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

export function useManagement(account: string, activity: Activity) {
  const client = useQueryClient();
  const activity_id = activity.id;
  const path = { activity_id };
  const run = <T>(request: (headers: Record<string, string>) => Promise<Answer<T>>) =>
    browserMutation(async (headers) => {
      if (!isCurrentAccount(client, account)) throw new ManagementError(undefined);
      return unwrap(await request(headers));
    });

  const refresh = async () => {
    if (!isCurrentAccount(client, account)) return;
    const queries = [
      activityKeys.detail(activity.public_slug),
      activityKeys.detail(activity_id),
      keys.roster(activity_id),
      keys.attendance(activity_id),
      keys.hosted,
      ["activities"],
      ["recommendations"],
      ["venues"],
    ];
    await Promise.all(
      queries.map((key) => client.invalidateQueries({ queryKey: privateKey(account, ...key) })),
    );
  };

  return {
    createVenue: (body: Schemas["VenueCreate"]) =>
      createVenue(body, () => isCurrentAccount(client, account)),
    save: (body: ActivityPatch) =>
      run((headers) =>
        api.PATCH("/api/v1/activities/{activity_id}", { headers, params: { path }, body }),
      ),
    cancel: (body: Schemas["CancelRequest"]) =>
      run((headers) =>
        api.POST("/api/v1/activities/{activity_id}/cancel", { headers, params: { path }, body }),
      ),
    remove: ({ id: rsvp_id, version }: RosterEntry) =>
      run((headers) =>
        api.POST("/api/v1/activities/{activity_id}/rsvps/{rsvp_id}/remove", {
          headers,
          params: { path: { ...path, rsvp_id } },
          body: { version },
        }),
      ),
    verify: (body: AttendanceUpdate) =>
      run((headers) =>
        api.PUT("/api/v1/activities/{activity_id}/attendance", { headers, params: { path }, body }),
      ),
    refresh,
  };
}
