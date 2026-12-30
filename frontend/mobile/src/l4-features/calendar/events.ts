// The rules of the calendar (A1.07), after the web's features/calendar. No React Native APIs, so
// tests/mobile/calendar.test.mjs can load it. Days are Malaysia days.
import { fromLocalInput, toLocalInput } from "@gatherx/i18n/time";

import type { Activity } from "../../lib/models";
import { addMonths } from "../../lib/month-grid";
import { addDays } from "../discovery/explore-filters";
import type { PersonalRsvp } from "../rsvp/api";

export type CalendarStatus = "hosting" | "confirmed" | "waitlisted" | "offered";
export type CalendarRange = { start: string; end: string };
export type CalendarEvent = { id: string; slug: string; title: string; start: string; end: string; status: CalendarStatus };

/** What a booking still means to its owner, or null once it is over. */
export function activeStatus(rsvp: Pick<PersonalRsvp, "status" | "offer_expires_at">, now: number): Exclude<CalendarStatus, "hosting"> | null {
  if (rsvp.status === "confirmed" || rsvp.status === "waitlisted") return rsvp.status;
  return rsvp.status === "offered" && Date.parse(rsvp.offer_expires_at ?? "") > now ? rsvp.status : null;
}

/** A month ("2026-12") as the half-open range of instants [start, end). */
export function monthRange(month: string): CalendarRange {
  const at = (first: string) => fromLocalInput(`${first}-01T00:00`) as string;
  return { start: at(month), end: at(addMonths(month, 1)) };
}

type Shown = Pick<Activity, "id" | "public_slug" | "title" | "status" | "starts_at" | "ends_at">;

/** An activity as a calendar entry, or null when it is not on or not in the range. */
export function toEvent(activity: Shown, status: CalendarStatus, range: CalendarRange): CalendarEvent | null {
  if (activity.status !== "published" && activity.status !== "completed") return null;
  if (Date.parse(activity.starts_at) >= Date.parse(range.end) || Date.parse(activity.ends_at) <= Date.parse(range.start)) return null;
  return { id: activity.id, slug: activity.public_slug, title: activity.title, start: activity.starts_at, end: activity.ends_at, status };
}

/** The days an entry is on. One that ends at midnight is not on the next day. */
export function eventDays({ start, end }: Pick<CalendarEvent, "start" | "end">): string[] {
  const last = toLocalInput(new Date(Date.parse(end) - 1)).slice(0, 10);
  const days = [toLocalInput(start).slice(0, 10)];
  while (days[days.length - 1] < last) days.push(addDays(days[days.length - 1], 1));
  return days;
}

/** The entries of each day, soonest first. */
export function byDay(events: readonly CalendarEvent[]): Map<string, CalendarEvent[]> {
  const days = new Map<string, CalendarEvent[]>();
  for (const event of [...events].sort((a, b) => Date.parse(a.start) - Date.parse(b.start)))
    for (const day of eventDays(event)) days.set(day, [...(days.get(day) ?? []), event]);
  return days;
}

/** Opens Google Calendar with the entry filled in; the address is never part of it. */
export function googleCalendarLink({ title, start, end }: Pick<CalendarEvent, "title" | "start" | "end">, activityUrl: string): string {
  const stamp = (value: string) => new Date(value).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const query = { action: "TEMPLATE", text: title, dates: `${stamp(start)}/${stamp(end)}`, details: activityUrl };
  return `https://calendar.google.com/calendar/render?${Object.entries(query).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&")}`;
}
