import type { Locale } from "@gatherx/i18n/metadata";
import type { Schemas } from "../../lib/api";
import { formatDate, formatTime, formatTimeRange, type Instant } from "../../lib/time";

/**
 * What the activity page derives from an `ActivityView`: seats, waitlist, the minimum headcount,
 * the activity's phase and its level. Pure functions with no browser APIs, so the Android rebuild
 * can reuse them. Who the viewer is lives in `hooks/useViewerRole.ts`, not here.
 */

type Activity = Pick<
  Schemas["ActivityView"],
  | "status"
  | "starts_at"
  | "ends_at"
  | "min_players"
  | "max_players"
  | "waitlist_capacity"
  | "confirmed_count"
  | "waitlist_count"
  | "skill_min"
  | "skill_max"
>;

/** Free seats; never negative (an edit can lower `max_players` below the seats taken). */
export function seatsLeft(activity: Activity): number {
  return Math.max(0, activity.max_players - activity.confirmed_count);
}

export function isFull(activity: Activity): boolean {
  return seatsLeft(activity) === 0;
}

/** Players still needed to reach `min_players`, the headcount the activity needs to go ahead. */
export function moreNeeded(activity: Activity): number {
  return Math.max(0, activity.min_players - activity.confirmed_count);
}

/** Share of seats taken, 0 to 100, for the progress bar. */
export function seatShare(activity: Activity): number {
  if (activity.max_players <= 0) return 0;
  return Math.min(100, Math.round((activity.confirmed_count / activity.max_players) * 100));
}

export type Waitlist =
  | { kind: "none" }
  | { kind: "full"; count: number }
  | { kind: "open"; count: number; capacity: number };

export function waitlist(activity: Activity): Waitlist {
  if (activity.waitlist_capacity <= 0) return { kind: "none" };
  if (activity.waitlist_count >= activity.waitlist_capacity) {
    return { kind: "full", count: activity.waitlist_count };
  }
  return { kind: "open", count: activity.waitlist_count, capacity: activity.waitlist_capacity };
}

export type Phase = "upcoming" | "started" | "ended" | "cancelled";

/** Where the activity is in time; times are half-open, so it has ended at exactly `ends_at`. */
export function phase(activity: Activity, now: Date): Phase {
  if (activity.status === "cancelled") return "cancelled";
  if (activity.status === "completed") return "ended";
  const time = now.getTime();
  if (time >= Date.parse(activity.ends_at)) return "ended";
  if (time >= Date.parse(activity.starts_at)) return "started";
  return "upcoming";
}

export type Level =
  { kind: "all" } | { kind: "one"; level: number } | { kind: "range"; min: number; max: number };

/** Skill levels run 1 to 5; the full range reads as "All levels". */
export function level(activity: Activity): Level {
  if (activity.skill_min <= 1 && activity.skill_max >= 5) return { kind: "all" };
  if (activity.skill_min === activity.skill_max) return { kind: "one", level: activity.skill_min };
  return { kind: "range", min: activity.skill_min, max: activity.skill_max };
}

/** "20:00 – 22:00" on one day; dates and times when the activity runs past midnight. */
export function timeSpan(start: Instant, end: Instant, locale: Locale): string {
  if (formatDate(start, locale) !== formatDate(end, locale)) {
    return formatTimeRange(start, end, locale);
  }
  return `${formatTime(start, locale)} – ${formatTime(end, locale)}`;
}
