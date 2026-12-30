import type { CalendarEvent } from "./api";

export function googleCalendarLink(
  { title, start, end }: Pick<CalendarEvent, "title" | "start" | "end">,
  activityUrl: string,
) {
  const stamp = (value: string) => new Date(value).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const link = new URL("https://calendar.google.com/calendar/render");
  link.search = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${stamp(start)}/${stamp(end)}`,
    details: activityUrl,
  }).toString();
  return link.href;
}
