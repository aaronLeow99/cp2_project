import { TZDate } from "@date-fns/tz";
import { APP_TIME_ZONE } from "../../lib/time";
import type { ActivityFilters } from "./api";

/**
 * Explore's filters as they live in the URL (`/explore?cat=&area=&from=&to=&price=`,
 * web_architecture section 4) and as the activity list sends them. Days are calendar days in
 * Asia/Kuala_Lumpur, never the browser's zone. Pure functions with no browser APIs.
 */

export type When = "any" | "today" | "weekend" | "week";
export const WHEN_PRESETS: readonly When[] = ["any", "today", "weekend", "week"];
export type Price = "free" | "paid";
export const PRICES: readonly Price[] = ["free", "paid"];

/**
 * Search terms (T-W2.05): trimmed, 2 to 80 characters, the limits of `GET /activities?q=`. The owner
 * asked for 100; the API caps at 80 and must not change, so this is the one place to change it.
 */
export const SEARCH_MIN = 2;
export const SEARCH_MAX = 80;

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

/** `area=all`: every area (no `area` means the home area). */
export const ALL_AREAS = "all";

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

/** The URL's filters after validation; `invalid` names the parameters to drop from the URL. */
export interface ExploreParams {
  cat: string | null;
  area: string | null;
  from: Day | null;
  to: Day | null;
  price: Price | null;
  invalid: string[];
}

/**
 * Reads the filters from the URL. A bad price, a bad day, a missing end or a range that ends before
 * it starts is invalid. Whether `cat` and `area` exist is checked against the catalogue by the
 * page, which has it.
 */
export function readExploreParams(params: URLSearchParams): ExploreParams {
  const invalid: string[] = [];
  const rawPrice = params.get("price");
  const price = PRICES.find((value) => value === rawPrice) ?? null;
  if (rawPrice !== null && price === null) invalid.push("price");
  let from = parseDay(params.get("from"));
  let to = parseDay(params.get("to"));
  const hasDays = params.has("from") || params.has("to");
  if (hasDays && (from === null || to === null || to < from)) {
    invalid.push(...["from", "to"].filter((key) => params.has(key)));
    from = null;
    to = null;
  }
  return {
    cat: params.get("cat") || null,
    area: params.get("area") || null,
    from,
    to,
    price,
    invalid,
  };
}

/**
 * What the activity list sends: the days become the half-open range [from 00:00, the day after
 * `to` 00:00) in `zone`, so the last day runs to 23:59.
 */
export function toActivityFilters(
  {
    categoryId,
    areaId,
    q,
    from,
    to,
    price,
  }: {
    categoryId?: string;
    areaId?: string;
    q?: string;
    from: Day | null;
    to: Day | null;
    price: Price | null;
  },
  zone = APP_TIME_ZONE,
): ActivityFilters {
  const filters: ActivityFilters = {};
  if (categoryId) filters.category_id = categoryId;
  if (areaId) filters.area_id = areaId;
  if (q) filters.q = q;
  if (price) filters.price = price;
  if (from && to) {
    filters.from_at = dayStart(from, zone);
    filters.until_at = dayStart(addDays(to, 1), zone);
  }
  return filters;
}
