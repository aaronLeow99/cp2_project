import type { components } from "@gatherx/api-client";
import type { Locale } from "@gatherx/i18n/metadata";
import { formatDate, formatTime, formatTimeRange } from "@gatherx/i18n/time";

type Schemas = components["schemas"];
type Instant = string | Date;

/**
 * What the activity page derives from an `ActivityView`: seats, waitlist, the minimum headcount,
 * the activity's phase and its level. A copy of the web's features/activities/activity-facts.ts
 * (tests/mobile/activity-facts.test.mjs compares the two). Who the viewer is lives in `viewer.ts`.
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

/** The host's level for the activity; every activity has one, All levels by default. */
export type ActivityLevel = Schemas["ActivityView"]["level"];
/** A participant's own level, given when the category asks for one (ADR 0026). */
export type RsvpLevel = Schemas["LevelChange"]["level"];

export const RSVP_LEVELS: readonly RsvpLevel[] = ["beginner", "intermediate", "advanced"];
export const ACTIVITY_LEVELS: readonly ActivityLevel[] = ["all_levels", ...RSVP_LEVELS];

/** A level value this build knows, e.g. a chat notice parameter from the server. */
export function isActivityLevel(value: unknown): value is ActivityLevel {
  return (ACTIVITY_LEVELS as readonly unknown[]).includes(value);
}

/**
 * Whether a participant's level differs from the activity's. Only a note: a level never blocks
 * joining, the waitlist or an offer (ADR 0026 decision 4). All levels fits everyone.
 */
export function levelMismatch(activity: ActivityLevel, mine: RsvpLevel | null): boolean {
  return activity !== "all_levels" && mine !== null && mine !== activity;
}

/** "20:00 – 22:00" on one day; dates and times when the activity runs past midnight. */
export function timeSpan(start: Instant, end: Instant, locale: Locale): string {
  if (formatDate(start, locale) !== formatDate(end, locale)) {
    return formatTimeRange(start, end, locale);
  }
  return `${formatTime(start, locale)} – ${formatTime(end, locale)}`;
}
