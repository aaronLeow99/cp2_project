// The numbers behind the profile's charts (A1.07), after the web's ProfileCharts. No React Native
// APIs, so tests/mobile/profile.test.mjs can load it.
import { toLocalInput } from "@gatherx/i18n/time";

import { addDays } from "../discovery/explore-filters";

export const WEEKS = 20;
const DAYS = WEEKS * 7;

/** The last 20 weeks up to today in Malaysia, oldest first; a day without a record counts 0. */
export function attendanceDays(heatmap: readonly { date: string; count: number }[], now: Date): { day: string; count: number }[] {
  const counts = new Map(heatmap.map(({ date, count }) => [date, count]));
  const today = toLocalInput(now).slice(0, 10);
  return Array.from({ length: DAYS }, (_, index) => {
    const day = addDays(today, index - DAYS + 1);
    return { day, count: counts.get(day) ?? 0 };
  });
}

/** The column and row (Monday first) of the `index`th day. */
export function heatSlot(firstDay: string, index: number): { column: number; row: number } {
  const lead = (new Date(`${firstDay}T00:00:00Z`).getUTCDay() + 6) % 7;
  return { column: Math.floor((index + lead) / 7), row: (index + lead) % 7 };
}

/** The outer end of a chart's outermost value: at least 5, so one visit stays small. */
export const radarScale = (counts: readonly number[]): number => Math.max(5, ...counts);

/** Axis `index` of `total`, clockwise from the top, at `share` of the radius around (0, 0). */
export function radarPoint(index: number, total: number, share: number): { x: number; y: number } {
  const angle = (index * 2 * Math.PI) / total - Math.PI / 2;
  return { x: Math.cos(angle) * share, y: Math.sin(angle) * share };
}
