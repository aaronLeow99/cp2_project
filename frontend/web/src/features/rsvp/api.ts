import { useQuery } from "@tanstack/react-query";
import { api, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";

export type MyRsvp = Schemas["PersonalRsvp"];

export const rsvpKeys = {
  upcoming: (limit: number) => ["rsvps", "upcoming", limit] as const,
  forActivity: (activityId: string) => ["rsvps", "activity", activityId] as const,
};

/** The user's active RSVPs that have not started yet, soonest first. */
export async function listUpcomingRsvps(limit: number): Promise<MyRsvp[]> {
  const { data } = await api.GET("/api/v1/users/me/rsvps", {
    params: { query: { upcoming: true, limit } },
  });
  if (!data) throw new AppError("errors:home.nextFailed");
  return data.items;
}

export function useUpcomingRsvps(limit: number) {
  return useQuery({ queryKey: rsvpKeys.upcoming(limit), queryFn: () => listUpcomingRsvps(limit) });
}

/** The user's RSVP for one activity in any status, or null when there is none. */
export async function getMyRsvpFor(activityId: string): Promise<MyRsvp | null> {
  const { data } = await api.GET("/api/v1/users/me/rsvps", {
    params: { query: { activity_id: activityId, limit: 1 } },
  });
  if (!data) throw new AppError("errors:activity.loadFailed");
  return data.items[0] ?? null;
}

/** Waits for the activity id (the page knows it only after the activity loads). */
export function useMyRsvpFor(activityId: string | undefined) {
  return useQuery({
    queryKey: rsvpKeys.forActivity(activityId ?? ""),
    queryFn: () => getMyRsvpFor(activityId ?? ""),
    enabled: activityId !== undefined,
    staleTime: 30_000,
  });
}
