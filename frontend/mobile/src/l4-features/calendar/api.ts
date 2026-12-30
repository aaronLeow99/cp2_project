import { useQuery } from "@tanstack/react-query";
import { File, Paths } from "expo-file-system";
import { isAvailableAsync, shareAsync } from "expo-sharing";

import { AppError } from "../../lib/errors";
import { viewerOf } from "../../lib/viewer";
import { api, authorized } from "../auth/authorized";
import { activitiesById, allBookings, hostedActivities } from "../personal/api";
import { mayReach } from "../personal/reach";
import { activeStatus, monthRange, toEvent, type CalendarEvent } from "./events";

/**
 * What the user hosts, joined or waits for in a month. A booking has a start but no end, so the
 * activities are read too: one that began in the month before may reach into this one.
 */
async function readMonth(month: string, signal: AbortSignal): Promise<CalendarEvent[]> {
  const range = monthRange(month);
  const [bookings, hosted] = await Promise.all([allBookings(signal), hostedActivities({ from_at: range.start, until_at: range.end }, signal)]);
  const events = new Map<string, CalendarEvent>();
  for (const activity of hosted) {
    const event = toEvent(activity, "hosting", range);
    if (event) events.set(event.id, event);
  }
  const now = Date.now();
  const joined = bookings.filter(
    (rsvp) => activeStatus(rsvp, now) !== null && mayReach(rsvp, Date.parse(range.start)) && Date.parse(rsvp.activity_starts_at) < Date.parse(range.end) && !events.has(rsvp.activity_id),
  );
  for (const activity of await activitiesById([...new Set(joined.map((rsvp) => rsvp.activity_id))], signal)) {
    const rsvp = viewerOf(activity).rsvp;
    const status = rsvp && activeStatus(rsvp, now);
    const event = status && toEvent(activity, status, range);
    if (event) events.set(event.id, event);
  }
  return [...events.values()];
}

export function useCalendar(month: string) {
  return useQuery({
    queryKey: ["activities", "calendar", month],
    queryFn: ({ signal }) => readMonth(month, signal),
    refetchOnWindowFocus: "always",
  });
}

/** Gets the activity's calendar file and hands it to Android's own list of apps. */
export async function shareCalendarFile(slug: string): Promise<void> {
  const { data, response } = await authorized((auth) =>
    api.GET("/api/v1/activities/{activity_id}/ics", { params: { path: { activity_id: slug } }, parseAs: "text", ...auth }),
  );
  if (!response.ok || typeof data !== "string" || !(await isAvailableAsync())) throw new AppError("calendar:downloadFailed");
  const file = new File(Paths.cache, "gatherx.ics");
  file.write(data);
  await shareAsync(file.uri, { mimeType: "text/calendar" });
}
