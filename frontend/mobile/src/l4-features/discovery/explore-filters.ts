// Explore's search and filters (A1.12), after the web's
// frontend/web/src/features/activities/explore-filters.ts. A copy, not a move: the web is the baseline
// and stays untouched. tests/mobile/explore-filters.test.mjs runs the web test file's cases for the days,
// the search and the request against this file, so those cannot drift unnoticed.
// Days are calendar days in Asia/Kuala_Lumpur through the shared time helpers, never the phone's zone.
import type { components } from "@gatherx/api-client";
import { APP_TIME_ZONE, fromLocalInput, toLocalInput } from "@gatherx/i18n/time";

import type { ActivityLevel } from "../../lib/activity-facts";

/** What the activity list is asked for. */
export interface ActivityFilters {
  mine?: boolean;
  /** Only the saved browse region (ADR 0027); the API refuses it together with `mine`. */
  browse?: boolean;
  q?: string;
  category_id?: string;
  from_at?: string;
  until_at?: string;
  level?: ActivityLevel;
  weekend?: boolean;
  time_of_day?: TimeOfDay;
  price?: "free";
  /** In sen; free activities are inside it. */
  max_fee_minor_units?: number;
  min_seats_left?: number;
  sort?: Sort;
}

/** Search terms: trimmed, 2 to 80 characters, the limits of `GET /activities?q=`. */
export const SEARCH_MIN = 2;
export const SEARCH_MAX = 80;

/** "none" (empty), "short" (under the minimum), "long" or "ok". */
export function readSearchTerm(text: string): { term: string; state: "none" | "short" | "long" | "ok" } {
  const term = text.trim();
  if (!term) return { term, state: "none" };
  if (term.length < SEARCH_MIN) return { term, state: "short" };
  if (term.length > SEARCH_MAX) return { term, state: "long" };
  return { term, state: "ok" };
}

/** A calendar day, "2026-12-19". */
export type Day = string;

/** `day` plus `count` calendar days. */
export function addDays(day: Day, count: number): Day {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + count)).toISOString().slice(0, 10);
}

/** Today's calendar day in `zone`. */
export function today(now: Date, zone = APP_TIME_ZONE): Day {
  return toLocalInput(now, zone).slice(0, 10);
}

/** 00:00 of `day` in `zone`, as a UTC ISO instant. */
export function dayStart(day: Day, zone = APP_TIME_ZONE): string {
  const instant = fromLocalInput(`${day}T00:00`, zone);
  if (instant === null) throw new RangeError(`not a calendar day: ${day}`);
  return instant;
}

/** The date menu's answers beside one day of the calendar. */
export const DATE_PRESETS = ["today", "tomorrow", "week"] as const;
export type DatePreset = (typeof DATE_PRESETS)[number];
/**
 * A preset by its name, or one day. The web keeps the days in the address; the App keeps the name, so
 * "Today" still means today when the App stays open past midnight.
 */
export type DateChoice = DatePreset | Day;

/** The days a choice covers, both ends included. */
export function daysOf(date: DateChoice, now: Date, zone = APP_TIME_ZONE): { from: Day; to: Day } {
  const start = today(now, zone);
  switch (date) {
    case "today":
      return { from: start, to: start };
    case "tomorrow":
      return { from: addDays(start, 1), to: addDays(start, 1) };
    case "week":
      return { from: start, to: addDays(start, 6) };
    default:
      return { from: date, to: date };
  }
}

/** A day of the calendar as a choice: today and tomorrow by their names. */
export function choiceOf(day: Day, now: Date, zone = APP_TIME_ZONE): DateChoice {
  return DATE_PRESETS.find((preset) => {
    const { from, to } = daysOf(preset, now, zone);
    return from === day && to === day;
  }) ?? day;
}

/** Upper price limits offered in Filters, in sen; free activities are inside each of them. */
export const PRICE_LIMITS = [1000, 2000, 5000] as const;
export const SEATS_LEFT = [1, 2, 4] as const;
type TimeOfDay = components["schemas"]["TimeOfDay"];
export const TIMES: readonly TimeOfDay[] = ["morning", "afternoon", "evening"];
export type Sort = components["schemas"]["ActivitySort"];
export const SORTS: readonly Sort[] = ["soonest", "fee_asc", "fee_desc", "seats_desc"];

export type ExploreFilters = {
  /** A category code. */
  cat: string | null;
  date: DateChoice | null;
  level: ActivityLevel | null;
  /** The coming Saturday and Sunday. */
  weekend: boolean;
  time: TimeOfDay | null;
  /** "free", or the most it may cost, in sen. */
  price: "free" | (typeof PRICE_LIMITS)[number] | null;
  seats: (typeof SEATS_LEFT)[number] | null;
};
export type FilterKey = keyof ExploreFilters;

export const NO_FILTERS: ExploreFilters = { cat: null, date: null, level: null, weekend: false, time: null, price: null, seats: null };

/** The filters in use, in the order of the pills. */
export function chosenFilters(filters: ExploreFilters): FilterKey[] {
  return (Object.keys(NO_FILTERS) as FilterKey[]).filter((key) => filters[key] !== NO_FILTERS[key]);
}

/** The filters without one of them. */
export function without(filters: ExploreFilters, key: FilterKey): ExploreFilters {
  return { ...filters, [key]: NO_FILTERS[key] };
}

type Asked = { categoryId?: string; q?: string; sort?: Sort };

/**
 * Explore's request: always in the browse region (ADR 0027). The days become the half-open range
 * [from 00:00, the day after `to` 00:00) in `zone`, so the last day runs to 23:59.
 */
export function toActivityFilters(filters: ExploreFilters, { categoryId, q, sort = "soonest" }: Asked, now: Date, zone = APP_TIME_ZONE): ActivityFilters {
  const request: ActivityFilters = { browse: true };
  if (q) request.q = q;
  if (categoryId) request.category_id = categoryId;
  if (filters.date) {
    const { from, to } = daysOf(filters.date, now, zone);
    request.from_at = dayStart(from, zone);
    request.until_at = dayStart(addDays(to, 1), zone);
  }
  if (filters.level) request.level = filters.level;
  if (filters.weekend) request.weekend = true;
  if (filters.time) request.time_of_day = filters.time;
  if (filters.price === "free") request.price = "free";
  else if (filters.price !== null) request.max_fee_minor_units = filters.price;
  if (filters.seats !== null) request.min_seats_left = filters.seats;
  if (sort !== "soonest") request.sort = sort;
  return request;
}

/** At most this many filters are suggested. */
const SUGGESTIONS = 3;

/**
 * What to say when nothing matches. `counts` has, for each filter in use, how many activities there are
 * without it: undefined while that is loading, or when it failed. "region": nothing is planned here at
 * all. "several": no single filter is the reason. `remove`: the filters to take away, best first.
 */
export function emptyAdvice(counts: readonly (number | undefined)[], loading: boolean): "region" | "several" | "wait" | "unknown" | { remove: number[] } {
  if (counts.length === 0) return "region";
  const remove = counts
    .map((count, index) => ({ count: count ?? 0, index }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, SUGGESTIONS)
    .map(({ index }) => index);
  if (remove.length > 0) return { remove };
  if (loading) return "wait";
  if (counts.includes(undefined)) return "unknown";
  return counts.length === 1 ? "region" : "several";
}
