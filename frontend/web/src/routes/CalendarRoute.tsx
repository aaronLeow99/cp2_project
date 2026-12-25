import { matchLocale, type Locale } from "@gatherx/i18n/metadata";
import { useMutation } from "@tanstack/react-query";
import type { DatesSetInfo } from "fullcalendar";
import { CalendarDays, ChevronLeft, ChevronRight, Download, ExternalLink } from "lucide-react";
import { createElement, useCallback, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { SkeletonRows, Waiting } from "../components/common/Waiting";
import { Button } from "../components/ui/button";
import { addDays, parseDay, today } from "../features/activities/explore-filters";
import { useSession } from "../features/auth/api";
import { downloadCalendar, useCalendar, type CalendarEvent } from "../features/calendar/api";
import { CalendarGrid, type CalendarView } from "../features/calendar/CalendarGrid";
import { googleCalendarLink } from "../features/calendar/links";
import { statusIcons } from "../features/calendar/status";
import { cn } from "../lib/cn";
import { useAppTranslation } from "../lib/i18n";
import { formatTimeRange } from "../lib/time";

const EMPTY: CalendarEvent[] = [];

export function CalendarRoute() {
  const account = useSession().data?.id;
  return account ? <PersonalCalendar key={account} account={account} /> : null;
}

function PersonalCalendar({ account }: { account: string }) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale(i18n.languages);
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "week" ? "week" : "month";
  const currentDay = today(new Date());
  const date = parseDay(params.get("date")) ?? currentDay;
  const [selected, select] = useState<string>();
  const [period, setPeriod] = useState<{
    key: string;
    start: string;
    end: string;
    title: string;
  }>();
  const key = `${view}/${date}/${locale}`;
  const onRange = useCallback(
    ({ start, end, view: calendarView }: DatesSetInfo) =>
      setPeriod({
        key,
        start: start.toISOString(),
        end: end.toISOString(),
        title: calendarView.title,
      }),
    [key],
  );
  const range = period?.key === key ? period : undefined;
  const query = useCalendar(account, range && { start: range.start, end: range.end });
  const events = query.data ?? EMPTY;
  const old = query.isPlaceholderData;
  const activity = events.find((event) => event.id === selected);

  function show(nextView: CalendarView, nextDate: string) {
    select(undefined);
    setParams({ view: nextView, date: nextDate });
  }

  function step(amount: number) {
    const [year, month] = date.split("-").map(Number);
    const nextMonth = new Date(Date.UTC(year, month - 1 + amount, 1)).toISOString().slice(0, 10);
    show(view, view === "week" ? addDays(date, 7 * amount) : nextMonth);
  }

  return (
    <section className="mx-auto grid w-full max-w-6xl min-w-0 gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-h1">{t("nav:calendar")}</h1>
          <p className="mt-1 text-body text-text-muted">{t("calendar:timeZone")}</p>
        </div>
        <div className="flex gap-1 rounded-full bg-surface p-1">
          {(["month", "week"] as const).map((mode) => (
            <Button
              key={mode}
              variant={view === mode ? "primary" : "ghost"}
              aria-pressed={view === mode}
              onClick={() => show(mode, date)}
            >
              {t(`calendar:${mode}`)}
            </Button>
          ))}
        </div>
      </header>
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 rounded-xl border border-border bg-surface p-3 md:p-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-h2" aria-live="polite">
              {period?.title}
            </h2>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("calendar:previous")}
                onClick={() => step(-1)}
              >
                <ChevronLeft aria-hidden="true" />
              </Button>
              <Button variant="outline" onClick={() => show(view, currentDay)}>
                {t("calendar:today")}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("calendar:next")}
                onClick={() => step(1)}
              >
                <ChevronRight aria-hidden="true" />
              </Button>
            </div>
          </div>
          <CalendarGrid
            date={date}
            view={view}
            locale={locale}
            events={events}
            onRange={onRange}
            onSelect={select}
          />
        </div>
        <aside className="grid gap-4 rounded-xl border border-border bg-surface p-4">
          <h2 className="text-h2">{t("calendar:agenda")}</h2>
          {query.isPending && (
            <Waiting>
              <SkeletonRows />
            </Waiting>
          )}
          {query.isError && (
            <div className="grid gap-2">
              <p role="alert">{t("calendar:loadFailed")}</p>
              <Button variant="outline" onClick={() => void query.refetch()}>
                {t("common:retry")}
              </Button>
            </div>
          )}
          {query.isSuccess && events.length === 0 && (
            <div className="grid justify-items-start gap-3 text-text-muted">
              <CalendarDays aria-hidden="true" className="size-6" />
              <p>{t("calendar:empty")}</p>
              <Button variant="outline" asChild>
                <Link to="/explore">{t("nav:explore")}</Link>
              </Button>
            </div>
          )}
          {activity && <CalendarExports key={activity.id} activity={activity} locale={locale} />}
          {events.length > 0 && (
            <ul
              aria-busy={old}
              className={cn("grid gap-1 transition-opacity", old && "opacity-50")}
            >
              {events.map((event) => (
                <li key={event.id}>
                  <Button
                    variant={event.id === selected ? "secondary" : "ghost"}
                    aria-pressed={event.id === selected}
                    className="h-auto min-h-12 w-full justify-start rounded-lg px-3 py-2 text-left whitespace-normal md:h-auto"
                    onClick={() => select(event.id)}
                  >
                    {createElement(statusIcons[event.status], {
                      "aria-hidden": true,
                      className: `calendar-marker calendar-marker-${event.status} size-4`,
                    })}
                    <span className="min-w-0 break-words">
                      <span className="line-clamp-2 text-label font-semibold wrap-anywhere">
                        {event.title}
                      </span>
                      <span className="block text-small text-text-muted">
                        {formatTimeRange(event.start, event.end, locale)} ·{" "}
                        {t(`calendar:status.${event.status}`)}
                      </span>
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </section>
  );
}

function CalendarExports({ activity, locale }: { activity: CalendarEvent; locale: Locale }) {
  const { t } = useAppTranslation();
  const path = `/a/${activity.slug}`;
  const download = useMutation({
    mutationFn: () => downloadCalendar(activity.slug),
    onSuccess: (file) => {
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = "gatherx.ics";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    },
  });

  return (
    <div
      className="grid gap-3 rounded-lg bg-surface-muted p-3"
      aria-label={t("calendar:exportOptions")}
      role="group"
    >
      <div>
        <h3 className="line-clamp-2 text-h3">{activity.title}</h3>
        <p className="mt-1 text-body text-text-muted">
          {formatTimeRange(activity.start, activity.end, locale)}
        </p>
        <p className="text-body text-text-muted">{t(`calendar:status.${activity.status}`)}</p>
      </div>
      <Button variant="outline" loading={download.isPending} onClick={() => download.mutate()}>
        <Download aria-hidden="true" />
        {t("calendar:download")}
      </Button>
      <Button
        variant="outline"
        className="h-auto min-h-12 px-3 py-2 text-center whitespace-normal"
        asChild
      >
        <a
          href={googleCalendarLink(activity, new URL(path, window.location.origin).href)}
          target="_blank"
          rel="noopener noreferrer"
        >
          <ExternalLink aria-hidden="true" />
          {t("calendar:google")}
        </a>
      </Button>
      {download.isError && <p role="alert">{t("calendar:downloadFailed")}</p>}
      <p className="text-small text-text-muted">{t("calendar:exportOnly")}</p>
      <Link className="text-label text-teal underline underline-offset-4" to={path}>
        {t("calendar:openActivity")}
      </Link>
    </div>
  );
}
