import { skipToken, useQuery } from "@tanstack/react-query";
import { api, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";
import { getActivity, listActivities, type Activity } from "../activities/api";
import { privateKey } from "../auth/session-cache";

export type CalendarStatus = "hosting" | "confirmed" | "waitlisted" | "offered";
export type CalendarRange = { start: string; end: string };
export type CalendarEvent = {
  id: string;
  slug: string;
  title: string;
  start: string;
  end: string;
  status: CalendarStatus;
};

function activeBooking(rsvp: Pick<Schemas["RsvpView"], "status" | "offer_expires_at">) {
  if (rsvp.status === "confirmed" || rsvp.status === "waitlisted") return rsvp.status;
  if (rsvp.status === "offered" && Date.parse(rsvp.offer_expires_at ?? "") > Date.now()) {
    return rsvp.status;
  }
}

async function personalActivityIds(end: string, signal: AbortSignal) {
  const ids = new Set<string>();
  let cursor: string | undefined;
  do {
    const { data } = await api.GET("/api/v1/users/me/rsvps", {
      params: { query: { limit: 100, cursor } },
      signal,
    });
    if (!data) throw new AppError("calendar:loadFailed");
    for (const rsvp of data.items) {
      if (activeBooking(rsvp) && Date.parse(rsvp.activity_starts_at) < Date.parse(end)) {
        ids.add(rsvp.activity_id);
      }
    }
    cursor = data.next_cursor ?? undefined;
  } while (cursor);
  return ids;
}

async function listCalendar(range: CalendarRange, signal: AbortSignal) {
  const events = new Map<string, CalendarEvent>();
  const record = (activity: Activity, status: CalendarStatus) => {
    const { starts_at: start, ends_at: end } = activity;
    if (
      (activity.status === "published" || activity.status === "completed") &&
      Date.parse(start) < Date.parse(range.end) &&
      Date.parse(end) > Date.parse(range.start)
    ) {
      events.set(activity.id, {
        id: activity.id,
        slug: activity.public_slug,
        title: activity.title,
        start,
        end,
        status,
      });
    }
  };
  const personal = personalActivityIds(range.end, signal);
  const hosted = async () => {
    let cursor: string | undefined;
    do {
      const page = await listActivities(
        { mine: true, from_at: range.start, until_at: range.end },
        100,
        cursor,
        signal,
      );
      for (const item of page.items) record(item, "hosting");
      cursor = page.next_cursor ?? undefined;
    } while (cursor);
  };
  const [ids] = await Promise.all([personal, hosted()]);
  const joined = [...ids].filter((id) => !events.has(id));
  // Personal RSVP rows have a start but no end or slug. Resolve details in batches so an
  // activity starting before the visible range still appears if its end overlaps the range.
  for (let index = 0; index < joined.length; index += 8) {
    const details = await Promise.all(
      joined.slice(index, index + 8).map((id) => getActivity(id, signal)),
    );
    for (const activity of details) {
      const rsvp = activity?.viewer?.rsvp;
      const status = rsvp && activeBooking(rsvp);
      if (activity && status) record(activity, status);
    }
  }
  return [...events.values()].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

export function useCalendar(account: string, range: CalendarRange | undefined) {
  return useQuery({
    queryKey: privateKey(account, "activities", "calendar", range),
    queryFn: range ? ({ signal }) => listCalendar(range, signal) : skipToken,
    refetchOnWindowFocus: "always",
    // The last period stays until the next one is here. Never the activities of another account,
    // and no "nothing here" for a period that has not answered.
    placeholderData: (previous: CalendarEvent[] | undefined, before) =>
      before?.queryKey[1] === account && previous?.length ? previous : undefined,
  });
}

export async function downloadCalendar(slug: string): Promise<Blob> {
  const { data, response } = await api.GET("/api/v1/activities/{activity_id}/ics", {
    params: { path: { activity_id: slug } },
    parseAs: "blob",
  });
  if (!response.ok || !data) throw new AppError("calendar:downloadFailed");
  return data;
}
