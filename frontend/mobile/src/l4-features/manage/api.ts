// The host's requests, after the web's features/manage/api.ts. The server decides who may send them.
import type { components } from "@gatherx/api-client";
import { apiErrorCode } from "@gatherx/i18n/api-errors";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";

import { AppError, type TranslationKey } from "../../lib/errors";
import { api, authorized, type Auth, type Result } from "../auth/authorized";
import { teamsKey } from "../teams/teams-requests";
import type { ActivityPatch } from "./patch";

type Schemas = components["schemas"];
export type RosterEntry = Schemas["RosterEntry"];
export type AttendanceEntry = Schemas["AttendanceEntry"];
export type AttendanceUpdate = Schemas["VerifyAttendance"] | Schemas["MarkRemainingPresent"];

const CODES: Record<string, TranslationKey> = {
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
};

export class ManagementError extends AppError {
  readonly code: string | undefined;

  constructor(code: string | undefined) {
    super((code && CODES[code]) || "activity:manage.failed");
    this.name = "ManagementError";
    this.code = code;
  }
}

async function run<T>(operation: (auth: Auth) => Promise<Result<T>>, signal?: AbortSignal): Promise<T> {
  const { data, error } = await authorized(operation, signal);
  if (data !== undefined) return data;
  throw new ManagementError(apiErrorCode(error));
}

const rosterKey = (id: string) => ["roster", id] as const;
const attendanceKey = (id: string) => ["attendance", id] as const;
const riskKey = (id: string) => ["risk", id] as const;
const first = undefined as string | undefined;

/** Everyone with a booking, served to the host only (INV-20). */
export function useRoster(activity_id: string) {
  return useInfiniteQuery({
    queryKey: rosterKey(activity_id),
    queryFn: ({ pageParam, signal }) =>
      run((auth) => api.GET("/api/v1/activities/{activity_id}/rsvps", { params: { path: { activity_id }, query: { cursor: pageParam } }, ...auth }), signal),
    initialPageParam: first,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

export function useAttendance(activity_id: string) {
  return useInfiniteQuery({
    queryKey: attendanceKey(activity_id),
    queryFn: ({ pageParam, signal }) =>
      run((auth) => api.GET("/api/v1/activities/{activity_id}/attendance", { params: { path: { activity_id }, query: { cursor: pageParam } }, ...auth }), signal),
    initialPageParam: first,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

/**
 * Whether too few people may come (ADR 0029), for the host. The server answers `may_fall_short` or
 * null, and null says nothing: not that enough people will come, nor why there is no warning. It asks
 * again when somebody joins or leaves (useActivityRealtime), after a change by the host and when the app
 * comes back. The last answer stays meanwhile; a request that fails takes it away until one is answered.
 */
export function useMayFallShort(activity_id: string, enabled: boolean): boolean {
  const { data, isError } = useQuery({
    queryKey: riskKey(activity_id),
    queryFn: ({ signal }) => run((auth) => api.GET("/api/v1/activities/{activity_id}/risk", { params: { path: { activity_id } }, ...auth }), signal),
    enabled,
    refetchOnWindowFocus: "always",
  });
  return enabled && !isError && data?.warning === "may_fall_short";
}

export const saveActivity = (activity_id: string, body: ActivityPatch) =>
  run((auth) => api.PATCH("/api/v1/activities/{activity_id}", { params: { path: { activity_id } }, body, ...auth }));

export const cancelActivity = (activity_id: string, body: Schemas["CancelRequest"]) =>
  run((auth) => api.POST("/api/v1/activities/{activity_id}/cancel", { params: { path: { activity_id } }, body, ...auth }));

export const removeParticipant = (activity_id: string, { id: rsvp_id, version }: RosterEntry) =>
  run((auth) => api.POST("/api/v1/activities/{activity_id}/rsvps/{rsvp_id}/remove", { params: { path: { activity_id, rsvp_id } }, body: { version }, ...auth }));

export const verifyAttendance = (activity_id: string, body: AttendanceUpdate) =>
  run((auth) => api.PUT("/api/v1/activities/{activity_id}/attendance", { params: { path: { activity_id } }, body, ...auth }));

/** Reads again everything a host's change can touch. */
export function useRefreshManaged(activityId: string) {
  const client = useQueryClient();
  return () =>
    Promise.all(
      [["activity"], ["activities"], ["recommendations"], ["rsvps"], ["chats"], ["venues"], rosterKey(activityId), attendanceKey(activityId), riskKey(activityId), teamsKey(activityId)].map((queryKey) =>
        client.invalidateQueries({ queryKey }),
      ),
    );
}
