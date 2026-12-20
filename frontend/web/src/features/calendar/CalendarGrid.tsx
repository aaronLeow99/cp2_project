import type { Locale } from "@gatherx/i18n/metadata";
import { Calendar, type DatesSetInfo } from "fullcalendar";
import dayGrid from "fullcalendar/daygrid";
import en from "fullcalendar/locales/en-gb";
import ms from "fullcalendar/locales/ms";
import zh from "fullcalendar/locales/zh-cn";
import classic from "fullcalendar/themes/classic";
import timeGrid from "fullcalendar/timegrid";
import { useEffect, useRef } from "react";
import { APP_TIME_ZONE } from "../../lib/time";
import type { CalendarEvent, CalendarStatus } from "./api";
import "fullcalendar/skeleton.css";
import "fullcalendar/themes/classic/theme.css";
import "./calendar.css";

const locales = { en, ms, "zh-CN": zh };
const views = { month: "dayGridMonth", week: "timeGridWeek" };
export type CalendarView = keyof typeof views;

const eventColors: Record<CalendarStatus, string> = {
  hosting: "var(--primary)",
  confirmed: "var(--success)",
  waitlisted: "var(--text-muted)",
  offered: "var(--warning)",
};

export function CalendarGrid({
  date,
  view,
  locale,
  events,
  onRange,
  onSelect,
}: {
  date: string;
  view: CalendarView;
  locale: Locale;
  events: CalendarEvent[];
  onRange: (info: DatesSetInfo) => void;
  onSelect: (id: string) => void;
}) {
  const node = useRef<HTMLDivElement>(null);
  const grid = useRef<Calendar | null>(null);

  useEffect(() => {
    if (!node.current) return;
    const calendar = new Calendar(node.current, {
      plugins: [classic, dayGrid, timeGrid],
      locale: locales[locale],
      timeZone: APP_TIME_ZONE,
      firstDay: 1,
      initialDate: date,
      initialView: views[view],
      headerToolbar: false,
      height: "auto",
      allDaySlot: false,
      slotDuration: "01:00:00",
      slotHeaderInterval: "02:00:00",
      slotHeaderFormat: { hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
      eventTimeFormat: { hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
      dayHeaderFormat: { weekday: "short" },
      fixedWeekCount: false,
      showNonCurrentDates: false,
      dayMaxEvents: 2,
      eventInteractive: true,
      datesSet: onRange,
      eventClick: ({ event }) => onSelect(event.id),
    });
    grid.current = calendar;
    calendar.render();
    return () => {
      calendar.destroy();
      grid.current = null;
    };
  }, [date, view, locale, onRange, onSelect]);

  useEffect(() => {
    grid.current?.setOption(
      "events",
      events.map(({ id, title, start, end, status }) => ({
        id,
        title,
        start,
        end,
        color: eventColors[status],
        textColor: status === "hosting" ? "var(--primary-fg)" : "var(--surface)",
      })),
    );
  }, [date, view, locale, onRange, onSelect, events]);

  return <div ref={node} className="gatherx-calendar min-w-0 text-text" />;
}
