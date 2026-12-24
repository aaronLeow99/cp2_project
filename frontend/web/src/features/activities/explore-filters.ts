import { TZDate } from "@date-fns/tz";
import { APP_TIME_ZONE } from "../../lib/time";
import type { BrowseQuery } from "./api";

/**
 * Explore's search and filters as they live in the URL
 * (`/explore?q=&cat=&from=&to=&level=&weekend=&time=&price=&max=&seats=&sort=`) and as the activity
 * list sends them. Days are calendar days in Asia/Kuala_Lumpur, never the browser's zone. Pure
 * functions with no browser APIs.
 */

export type When = "any" | "today" | "tomorrow" | "weekend" | "week";
const WHEN_PRESETS: readonly When[] = ["any", "today", "tomorrow", "weekend", "week"];
/** The date menu's answers; the weekend is in Filters (D-39), and still named in older links. */
export const DATE_PRESETS = ["any", "today", "tomorrow", "week"] as const;
export type Price = "free" | "paid";
export const PRICES: readonly Price[] = ["free", "paid"];

/**
 * Search terms (T-W2.05): trimmed, 2 to 80 characters, the limits of `GET /activities?q=`. The owner
 * asked for 100; the API caps at 80 and must not change, so this is the one place to change it.
 */
export const SEARCH_MIN = 2;
export const SEARCH_MAX = 80;

/** The wait after the last key before a search is sent (ui-spec 3.8, `search.debounce`). */
export const SEARCH_DEBOUNCE = 250;

/** The URL's `q`, trimmed: "none" (empty), "short" (under the minimum), "long" or "ok". */
export function readSearchTerm(params: URLSearchParams): {
  term: string;
  state: "none" | "short" | "long" | "ok";
} {
  const term = (params.get("q") ?? "").trim();
  if (!term) return { term, state: "none" };
  if (term.length < SEARCH_MIN) return { term, state: "short" };
  if (term.length > SEARCH_MAX) return { term, state: "long" };
  return { term, state: "ok" };
}

/** A calendar day, "2026-12-19". */
export type Day = string;

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The day if `value` is a real calendar day ("2026-02-30" is not), else null. */
export function parseDay(value: string | null): Day | null {
  const match = value === null ? null : DAY.exec(value);
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? (value as Day)
    : null;
}

function fromParts(date: Date): Day {
  return date.toISOString().slice(0, 10);
}

/** `day` plus `count` calendar days. */
export function addDays(day: Day, count: number): Day {
  const [year, month, date] = day.split("-").map(Number);
  return fromParts(new Date(Date.UTC(year, month - 1, date + count)));
}

/** 0 Sunday ... 6 Saturday. */
function weekday(day: Day): number {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date)).getUTCDay();
}

/** Today's calendar day in `zone`. */
export function today(now: Date, zone = APP_TIME_ZONE): Day {
  const local = new TZDate(now.getTime(), zone);
  return fromParts(new Date(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate())));
}

/**
 * The days a preset covers, both ends included; null for "any". "This weekend" is the coming
 * Saturday and Sunday; on a Saturday or a Sunday it starts today (owner, 2026-12-16).
 */
export function presetDays(
  when: When,
  now: Date,
  zone = APP_TIME_ZONE,
): { from: Day; to: Day } | null {
  const start = today(now, zone);
  switch (when) {
    case "any":
      return null;
    case "today":
      return { from: start, to: start };
    case "tomorrow":
      return { from: addDays(start, 1), to: addDays(start, 1) };
    case "week":
      return { from: start, to: addDays(start, 6) };
    case "weekend": {
      const day = weekday(start);
      if (day === 0) return { from: start, to: start };
      if (day === 6) return { from: start, to: addDays(start, 1) };
      const saturday = addDays(start, 6 - day);
      return { from: saturday, to: addDays(saturday, 1) };
    }
  }
}

/** Which preset the days match today, "any" without days, or null for other days. */
export function presetOf(
  from: Day | null,
  to: Day | null,
  now: Date,
  zone = APP_TIME_ZONE,
): When | null {
  if (from === null && to === null) return "any";
  return (
    WHEN_PRESETS.find((when) => {
      const days = presetDays(when, now, zone);
      return days !== null && days.from === from && days.to === to;
    }) ?? null
  );
}

/** 00:00 of `day` in `zone`, as a UTC ISO instant. */
export function dayStart(day: Day, zone = APP_TIME_ZONE): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(new TZDate(year, month - 1, date, 0, 0, zone).getTime()).toISOString();
}

/** Upper price limits offered in Filters, in sen; free activities are inside each of them. */
export const PRICE_LIMITS = [1000, 2000, 5000] as const;
export const SEATS_LEFT = [1, 2, 4] as const;
export const TIMES = ["morning", "afternoon", "evening"] as const;
export const SORTS = ["soonest", "fee_asc", "fee_desc", "seats_desc"] as const;
export const LEVELS = ["all_levels", "beginner", "intermediate", "advanced"] as const;
export type TimeOfDay = (typeof TIMES)[number];
export type Sort = (typeof SORTS)[number];
export type Level = (typeof LEVELS)[number];

/** Explore's filters after validation. `cat` is a category code; `max` is in sen. */
export interface ExploreFilters {
  cat: string | null;
  from: Day | null;
  to: Day | null;
  level: Level | null;
  weekend: boolean;
  time: TimeOfDay | null;
  price: Price | null;
  max: number | null;
  seats: number | null;
}

/** Every filter a pill stands for; the two days are one. */
export type FilterKey = "cat" | "days" | "level" | "weekend" | "time" | "price" | "seats";
const PARAMS: Record<FilterKey, readonly string[]> = {
  cat: ["cat"],
  days: ["from", "to"],
  level: ["level"],
  weekend: ["weekend"],
  time: ["time"],
  price: ["price", "max"],
  seats: ["seats"],
};
export const FILTER_KEYS = Object.keys(PARAMS) as FilterKey[];

/** The filters in use, in the order of the pills. */
export function chosenFilters(filters: ExploreFilters): FilterKey[] {
  const { from, price, max } = filters;
  return FILTER_KEYS.filter((key) =>
    key === "days"
      ? from !== null
      : key === "price"
        ? price !== null || max !== null
        : Boolean(filters[key]),
  );
}

/** The change that takes one filter away and leaves the others alone. */
export function cleared(key: FilterKey): Partial<ExploreFilters> {
  return Object.fromEntries(
    PARAMS[key].map((param) => [param, NO_FILTERS[param as keyof ExploreFilters]]),
  );
}

/** Writes the given filters into the URL's parameters; an empty one leaves it. */
export function writeFilters(params: URLSearchParams, change: Partial<ExploreFilters>): void {
  for (const [key, value] of Object.entries(change)) {
    if (value === null || value === false) params.delete(key);
    else params.set(key, value === true ? "1" : String(value));
  }
}

export const NO_FILTERS: ExploreFilters = {
  cat: null,
  from: null,
  to: null,
  level: null,
  weekend: false,
  time: null,
  price: null,
  max: null,
  seats: null,
};

/**
 * Reads the filters from the URL; `invalid` names the parameters to drop from it. A value that is
 * not offered, a bad day, a missing end or a range that ends before it starts is invalid, and so is
 * `area` of an older link: the region is a setting now (ADR 0027). Whether `cat` exists is checked
 * by the page, which has the catalogue.
 */
export function readExploreParams(params: URLSearchParams): {
  filters: ExploreFilters;
  sort: Sort;
  invalid: string[];
} {
  const invalid: string[] = params.has("area") ? ["area"] : [];
  function one<T extends string | number>(key: string, offered: readonly T[]): T | null {
    const raw = params.get(key);
    const value = offered.find((item) => String(item) === raw) ?? null;
    if (raw !== null && value === null) invalid.push(key);
    return value;
  }
  let from = parseDay(params.get("from"));
  let to = parseDay(params.get("to"));
  if ((params.has("from") || params.has("to")) && (from === null || to === null || to < from)) {
    invalid.push(...["from", "to"].filter((key) => params.has(key)));
    from = null;
    to = null;
  }
  const price = one("price", PRICES);
  let max = one("max", PRICE_LIMITS);
  if (price === "free" && max !== null) {
    invalid.push("max");
    max = null;
  }
  return {
    filters: {
      cat: params.get("cat") || null,
      from,
      to,
      level: one("level", LEVELS),
      weekend: one("weekend", ["1"]) !== null,
      time: one("time", TIMES),
      price,
      max,
      seats: one("seats", SEATS_LEFT),
    },
    sort: one("sort", SORTS) ?? "soonest",
    invalid,
  };
}

/**
 * What the activity list sends, in the user's browse region: the days become the half-open range
 * [from 00:00, the day after `to` 00:00) in `zone`, so the last day runs to 23:59.
 */
export function toBrowseQuery(
  filters: ExploreFilters,
  { categoryId, q, sort = "soonest" }: { categoryId?: string; q?: string; sort?: Sort },
  zone = APP_TIME_ZONE,
): BrowseQuery {
  const query: BrowseQuery = { browse: true };
  if (q) query.q = q;
  if (categoryId) query.category_id = categoryId;
  if (filters.from && filters.to) {
    query.from_at = dayStart(filters.from, zone);
    query.until_at = dayStart(addDays(filters.to, 1), zone);
  }
  if (filters.level) query.level = filters.level;
  if (filters.weekend) query.weekend = true;
  if (filters.time) query.time_of_day = filters.time;
  if (filters.price) query.price = filters.price;
  if (filters.max !== null) query.max_fee_minor_units = filters.max;
  if (filters.seats !== null) query.min_seats_left = filters.seats;
  if (sort !== "soonest") query.sort = sort;
  return query;
}
