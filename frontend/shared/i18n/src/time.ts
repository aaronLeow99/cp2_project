import { TZDate, tz } from "@date-fns/tz";
import type { Locale } from "./metadata";
import { format, parseISO, type Locale as DateLocale } from "date-fns";
// One import per locale: Metro (the Android bundler) does not tree-shake the "date-fns/locale"
// barrel, which would add about 100 languages to the app.
import { enGB } from "date-fns/locale/en-GB";
import { ms } from "date-fns/locale/ms";
import { zhCN } from "date-fns/locale/zh-CN";

/**
 * Date and time display. The API sends and receives UTC instants (ISO 8601); every screen shows
 * them in APP_TIME_ZONE (web_architecture section 2; the pilot runs in Malaysia, UTC+8, no DST).
 * Each helper takes the zone as a parameter so a per-user zone can replace the default later.
 * No browser or React Native APIs here: the web and the Android app share this file (moved from
 * the web's lib/time.ts in A1.01), so both show the same text. date-fns formats from its own
 * locale data, not from the device's Intl, so the output does not depend on the JS engine.
 */

export const APP_TIME_ZONE = "Asia/Kuala_Lumpur";

/** An instant from the API (ISO 8601 string) or a Date. */
export type Instant = string | Date;

// en uses the British order (10 Dec 2026, 20:00), as written in Malaysia.
const DATE_LOCALES: Record<Locale, DateLocale> = {
  en: enGB,
  "zh-CN": zhCN,
  ms,
};

function show(
  value: Instant,
  pattern: string,
  locale: Locale,
  zone: string,
): string {
  const date = typeof value === "string" ? parseISO(value) : value;
  return format(date, pattern, { in: tz(zone), locale: DATE_LOCALES[locale] });
}

/** "10 Dec 2026" · "2026-12-10" · "10 Dis 2026". */
export function formatDate(
  value: Instant,
  locale: Locale,
  zone = APP_TIME_ZONE,
): string {
  return show(value, "PP", locale, zone);
}

/** Format a calendar date (YYYY-MM-DD) whose day is already known. */
export function calendarDayFormatter(
  locale: Locale,
  options: Intl.DateTimeFormatOptions,
) {
  const formatter = new Intl.DateTimeFormat(
    locale === "en" ? "en-GB" : locale,
    {
      ...options,
      timeZone: "UTC",
    },
  );
  return (day: string) => formatter.format(Date.parse(`${day}T00:00:00Z`));
}

/** "20:00" · "下午 8:00" · "20.00". */
export function formatTime(
  value: Instant,
  locale: Locale,
  zone = APP_TIME_ZONE,
): string {
  return show(value, "p", locale, zone);
}

// Weekday and day without the year, for cards: "Fri, 12 Dec" · "12月12日 周五" · "Jum, 12 Dis".
const DAY_PATTERNS: Record<Locale, string> = {
  en: "EEE, d MMM",
  "zh-CN": "M月d日 EEE",
  ms: "EEE, d MMM",
};

/** A short day for cards, for example "Fri, 12 Dec". */
export function formatDay(
  value: Instant,
  locale: Locale,
  zone = APP_TIME_ZONE,
): string {
  return show(value, DAY_PATTERNS[locale], locale, zone);
}

/** A calendar badge: short month and day of month, for example { month: "Dec", day: "12" }. */
export function formatBadge(
  value: Instant,
  locale: Locale,
  zone = APP_TIME_ZONE,
): { month: string; day: string } {
  return {
    month: show(value, "MMM", locale, zone),
    day: show(value, "d", locale, zone),
  };
}

/**
 * "This weekend" in `zone`: [Saturday 00:00, Monday 00:00) as UTC ISO instants. On Saturday and
 * Sunday it is the current weekend, otherwise the coming one.
 */
export function weekendRange(
  now: Date,
  zone = APP_TIME_ZONE,
): { from: string; until: string } {
  const local = new TZDate(now.getTime(), zone);
  const weekday = local.getDay(); // 0 Sunday ... 6 Saturday
  const toSaturday = weekday === 0 ? -1 : 6 - weekday;
  const day = (offset: number) =>
    new Date(
      new TZDate(
        local.getFullYear(),
        local.getMonth(),
        local.getDate() + toSaturday + offset,
        0,
        0,
        zone,
      ).getTime(),
    ).toISOString();
  return { from: day(0), until: day(2) };
}

/** Date and time together, for example "10 Dec 2026, 20:00". */
export function formatDateTime(
  value: Instant,
  locale: Locale,
  zone = APP_TIME_ZONE,
): string {
  return show(value, "PPp", locale, zone);
}

/** A place in an order: "1st" · "第 1" · "ke-1". The locale data that writes dates has it. */
export function formatOrdinal(number: number, locale: Locale): string {
  return DATE_LOCALES[locale].localize.ordinalNumber(number);
}

/** A half-open range [start, end): the date appears once when both ends fall on the same day. */
export function formatTimeRange(
  start: Instant,
  end: Instant,
  locale: Locale,
  zone = APP_TIME_ZONE,
): string {
  const sameDay =
    show(start, "yyyy-MM-dd", locale, zone) ===
    show(end, "yyyy-MM-dd", locale, zone);
  const last = sameDay
    ? formatTime(end, locale, zone)
    : formatDateTime(end, locale, zone);
  return `${formatDateTime(start, locale, zone)} – ${last}`;
}

/** The value for an <input type="datetime-local"> showing `value` in `zone`. */
export function toLocalInput(value: Instant, zone = APP_TIME_ZONE): string {
  const date = typeof value === "string" ? parseISO(value) : value;
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const { year, month, day, hour, minute } = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

const LOCAL_INPUT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/**
 * The UTC ISO instant for a datetime-local value entered in `zone`, or null when the value is not
 * a real wall-clock time (wrong shape, 30 February, 24:00).
 */
export function fromLocalInput(
  value: string,
  zone = APP_TIME_ZONE,
): string | null {
  const match = LOCAL_INPUT.exec(value);
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const date = new TZDate(year, month - 1, day, hour, minute, zone);
  if (Number.isNaN(date.getTime()) || toLocalInput(date, zone) !== value)
    return null;
  return new Date(date.getTime()).toISOString();
}
