import type { Activity } from "./api";
import type { MyRsvp } from "../rsvp/api";

type Capacity = Pick<
  Activity,
  | "status"
  | "ends_at"
  | "confirmed_count"
  | "min_players"
  | "max_players"
  | "waitlist_count"
  | "waitlist_capacity"
>;

export function activityFacts(activity: Capacity, now: number) {
  const cancelled = activity.status === "cancelled";
  const ended =
    !cancelled && (activity.status === "completed" || Date.parse(activity.ends_at) <= now);
  return {
    cancelled,
    ended,
    full: activity.confirmed_count >= activity.max_players,
    needed: cancelled || ended ? 0 : Math.max(0, activity.min_players - activity.confirmed_count),
    waitlistFull: activity.waitlist_count >= activity.waitlist_capacity,
  };
}

/** Only confirmed and offered RSVPs hold a seat. */
export function holdsPlace(rsvp: Pick<MyRsvp, "status"> | null | undefined) {
  return rsvp?.status === "confirmed" || rsvp?.status === "offered";
}
