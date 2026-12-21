import type { Locale } from "@gatherx/i18n/metadata";
import { useId } from "react";
import { useAppTranslation } from "../../../lib/i18n";
import { calendarDayFormatter, toLocalInput } from "../../../lib/time";
import { useCategories } from "../../activities/api";
import { addDays } from "../../activities/explore-filters";
import type { ProfileStats } from "../api";

const CELL = 15;
const DAYS = 20 * 7;
const HEAT = ["fill-surface-muted", "fill-text/30", "fill-text/60", "fill-text"];
const PILOT = ["badminton", "futsal", "board-games"] as const;
const CARD = "min-w-0 rounded-xl border border-border bg-surface p-4 md:p-5";

export function attendanceDays(heatmap: ProfileStats["heatmap"], now: Date) {
  const end = toLocalInput(now).slice(0, 10);
  const counts = new Map(heatmap.map(({ date, count }) => [date, count]));
  return Array.from({ length: DAYS }, (_, index) => {
    const day = addDays(end, index - DAYS + 1);
    return { day, count: counts.get(day) ?? 0 };
  });
}

function Heatmap({ heatmap, locale }: { heatmap: ProfileStats["heatmap"]; locale: Locale }) {
  const { t } = useAppTranslation();
  const heading = useId();
  const days = attendanceDays(heatmap, new Date());
  const firstWeekday = (new Date(`${days[0].day}T00:00:00Z`).getUTCDay() + 6) % 7;
  const total = days.reduce((sum, { count }) => sum + count, 0);
  const weekdayLabel = calendarDayFormatter(locale, { weekday: "short" });
  const monthLabel = calendarDayFormatter(locale, { month: "short" });
  const dateLabel = calendarDayFormatter(locale, { dateStyle: "medium" });
  const legend = [
    t("profile:chart.zero"),
    t("profile:chart.one"),
    t("profile:chart.two"),
    t("profile:chart.threePlus"),
  ];
  return (
    <section aria-labelledby={heading} className={CARD}>
      <h2 id={heading} className="font-display text-lg font-semibold">
        {t("profile:chart.heatmap")}
      </h2>
      <p className="mt-1 text-sm text-text-muted">{t("profile:chart.period", { count: total })}</p>
      <svg viewBox="0 0 369 132" className="mt-4 w-full" aria-hidden="true" focusable="false">
        {[0, 2, 4, 6].map((index) => (
          <text key={index} x="0" y={33 + index * CELL} className="fill-text-muted text-2xs">
            {weekdayLabel(addDays("2024-01-01", index))}
          </text>
        ))}
        {days.map(({ day, count }, index) => {
          const slot = index + firstWeekday;
          const col = Math.floor(slot / 7);
          return (
            <g key={day}>
              {day.endsWith("-01") && (
                <text x={45 + col * CELL} y="12" className="fill-text-muted text-2xs">
                  {monthLabel(day)}
                </text>
              )}
              <rect
                x={45 + col * CELL}
                y={23 + (slot % 7) * CELL}
                width="11"
                height="11"
                rx="2"
                className={HEAT[Math.min(count, 3)]}
              >
                <title>
                  {t("profile:chart.dayCount", {
                    date: dateLabel(day),
                    count,
                  })}
                </title>
              </rect>
            </g>
          );
        })}
      </svg>
      <ul
        aria-label={t("profile:chart.legend")}
        className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-text-muted"
      >
        {legend.map((label, index) => (
          <li key={label} className="flex items-center gap-1.5">
            <svg aria-hidden="true" viewBox="0 0 12 12" className="size-3">
              <rect width="12" height="12" rx="2" className={HEAT[index]} />
            </svg>
            {label}
          </li>
        ))}
      </ul>
      <details className="mt-4 border-t border-border pt-3">
        <summary className="cursor-pointer rounded-sm text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">
          {t("profile:chart.days")}
        </summary>
        <table className="mt-2 w-full text-sm">
          <caption className="sr-only">{t("profile:chart.heatmap")}</caption>
          <thead>
            <tr className="text-left">
              <th scope="col">{t("profile:chart.date")}</th>
              <th scope="col" className="text-right">
                {t("profile:chart.attended")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {[...days].reverse().map(({ day, count }) => (
              <tr key={day}>
                <th scope="row" className="py-1.5 text-left font-normal">
                  <time dateTime={day}>{dateLabel(day)}</time>
                </th>
                <td className="text-right tabular-nums">{count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

const point = (index: number, scale: number) => {
  const angle = (index * Math.PI) / 2 - Math.PI / 2;
  return { x: 168 + Math.cos(angle) * 57 * scale, y: 82 + Math.sin(angle) * 57 * scale };
};

function Radar({ counts }: { counts: ProfileStats["categories"] }) {
  const { t } = useAppTranslation();
  const heading = useId();
  const categories = useCategories();
  const named = new Map(categories.data?.map(({ id, code }) => [id, code]));
  const values = PILOT.map((code) => ({
    name: t(`categories:${code}`),
    count: counts.reduce(
      (sum, row) => sum + (named.get(row.category_id) === code ? row.count : 0),
      0,
    ),
  }));
  const total = counts.reduce((sum, row) => sum + row.count, 0);
  const pilot = values.reduce((sum, row) => sum + row.count, 0);
  const axes = [...values, { name: t("profile:chart.other"), count: total - pilot }];
  const max = Math.max(1, ...axes.map((axis) => axis.count));
  const points = (fraction: (index: number) => number) =>
    axes
      .map((_, index) => {
        const { x, y } = point(index, fraction(index));
        return `${x},${y}`;
      })
      .join(" ");
  return (
    <section aria-labelledby={heading} className={CARD}>
      <h2 id={heading} className="font-display text-lg font-semibold">
        {t("profile:chart.radar")}
      </h2>
      <p className="mt-1 text-sm text-text-muted">{t("profile:chart.allTime")}</p>
      {categories.isError ? (
        <p role="alert" className="mt-4 text-sm text-text-muted">
          {t("errors:categories.loadFailed")}
        </p>
      ) : categories.isPending ? (
        <p role="status" className="mt-4 text-sm text-text-muted">
          {t("common:loading")}
        </p>
      ) : (
        <>
          <svg
            viewBox="0 0 336 164"
            className="mx-auto mt-2 h-40 w-full"
            aria-hidden="true"
            focusable="false"
          >
            {[0.25, 0.5, 0.75, 1].map((scale) => (
              <polygon
                key={scale}
                points={points(() => scale)}
                className="fill-none stroke-border"
              />
            ))}
            {axes.map(({ name }, index) => {
              const { x, y } = point(index, 1);
              return <line key={name} x1="168" y1="82" x2={x} y2={y} className="stroke-border" />;
            })}
            <polygon
              points={points((index) => axes[index].count / max)}
              className="fill-text/25 stroke-text stroke-2"
            />
            {axes.map(({ name, count }, index) => {
              const { x, y } = point(index, count / max);
              const labels = [
                { x: 168, y: 14, anchor: "middle" },
                { x: 234, y: 85, anchor: "start" },
                { x: 168, y: 158, anchor: "middle" },
                { x: 101, y: 85, anchor: "end" },
              ] as const;
              const label = labels[index];
              return (
                <g key={name}>
                  <circle cx={x} cy={y} r="3" className="fill-text" />
                  <text
                    x={label.x}
                    y={label.y}
                    textAnchor={label.anchor}
                    className="fill-text-muted text-xs"
                  >
                    {name}
                  </text>
                </g>
              );
            })}
          </svg>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            {axes.map(({ name, count }) => (
              <div
                key={name}
                className="flex min-w-0 items-center justify-between gap-2 rounded-md bg-surface-muted px-2 py-1.5"
              >
                <dt className="min-w-0 break-words">{name}</dt>
                <dd className="font-semibold tabular-nums">{count}</dd>
              </div>
            ))}
          </dl>
          {total === 0 && (
            <p className="mt-3 text-sm text-text-muted">{t("profile:chart.empty")}</p>
          )}
        </>
      )}
    </section>
  );
}

export function ProfileCharts({
  stats,
  locale,
  own,
}: {
  stats: ProfileStats;
  locale: Locale;
  own: boolean;
}) {
  const { t } = useAppTranslation();
  const rateHeading = useId();
  const rate = stats.show_up_rate;
  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      {own && (
        <section aria-labelledby={rateHeading} className={`${CARD} lg:col-span-2`}>
          <h2 id={rateHeading} className="font-display text-lg font-semibold">
            {t("profile:attendanceRate.title")}
          </h2>
          {rate ? (
            <p className="mt-1 font-display text-2xl font-semibold tabular-nums">
              {new Intl.NumberFormat(locale, {
                style: "percent",
                maximumFractionDigits: 1,
              }).format(rate.rate)}
            </p>
          ) : (
            <p className="mt-1 text-sm text-text-muted">
              {t("profile:attendanceRate.insufficient")}
            </p>
          )}
        </section>
      )}
      <Heatmap heatmap={stats.heatmap} locale={locale} />
      <Radar counts={stats.categories} />
    </div>
  );
}
