import { useQuery } from "@tanstack/react-query";
import { api, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";

export type MyRsvp = Schemas["PersonalRsvp"];

export const rsvpKeys = { upcoming: (limit: number) => ["rsvps", "upcoming", limit] as const };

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
