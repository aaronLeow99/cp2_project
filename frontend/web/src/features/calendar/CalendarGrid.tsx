import type { Locale } from "@gatherx/i18n/metadata";
import { Calendar, type DatesSetInfo, type EventDisplayInfo } from "fullcalendar";
import dayGrid from "fullcalendar/daygrid";
import en from "fullcalendar/locales/en-gb";
import ms from "fullcalendar/locales/ms";
import zh from "fullcalendar/locales/zh-cn";
import classic from "fullcalendar/themes/classic";
import timeGrid from "fullcalendar/timegrid";
import { useEffect, useRef } from "react";
import { useAppTranslation } from "../../lib/i18n";
import { APP_TIME_ZONE } from "../../lib/time";
import type { CalendarEvent, CalendarStatus } from "./api";
import { statusIcons } from "./status";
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

const statuses = Object.keys(statusIcons) as CalendarStatus[];

/** An event as the theme draws it, with the icon of its status first and the status in words last. */
function eventContent(icons: HTMLElement | null, info: EventDisplayInfo) {
  const { status, statusLabel } = info.event.extendedProps as Record<string, string>;
  const part = (className: string, text: string) => {
    const element = document.createElement("div");
    element.className = className;
    element.textContent = text;
    return element;
  };
  const time = info.timeText ? [part(info.timeClass, info.timeText)] : [];
  const title = part(info.titleClass, info.event.title);
  const icon = icons?.querySelector(`[data-status="${status}"]`)?.cloneNode(true);
  // In a short box the theme puts the time after the title, where a narrow column cuts it off.
  if (icon) ((!info.isShort && time[0]) || title).prepend(icon);
  return { domNodes: [...time, title, part("sr-only", statusLabel)] };
}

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
  const { t } = useAppTranslation();
  const node = useRef<HTMLDivElement>(null);
  const icons = useRef<HTMLDivElement>(null);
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
      eventContent: (info) => eventContent(icons.current, info),
      listItemEventClass: "calendar-list-event",
      listItemEventBeforeClass: "calendar-event-dot",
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
        status,
        statusLabel: t(`calendar:status.${status}`),
        color: eventColors[status],
        textColor: status === "hosting" ? "var(--primary-fg)" : "var(--surface)",
      })),
    );
  }, [date, view, locale, onRange, onSelect, events, t]);

  return (
    <>
      <div ref={node} className="gatherx-calendar min-w-0 text-text" />
      {/* Copied into each event: the calendar draws outside React. */}
      <div ref={icons} hidden>
        {statuses.map((status) => {
          const Icon = statusIcons[status];
          return (
            <Icon
              key={status}
              data-status={status}
              aria-hidden="true"
              className="calendar-event-icon"
              strokeWidth={2.5}
            />
          );
        })}
      </div>
    </>
  );
}
