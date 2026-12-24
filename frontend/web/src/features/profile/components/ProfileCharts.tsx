import { isCategoryCode, type Locale } from "@gatherx/i18n/metadata";
import { createElement, useId, type CSSProperties } from "react";
import { Waiting } from "../../../components/common/Waiting";
import { categoryIcon } from "../../../components/common/category-visual";
import { Button } from "../../../components/ui/button";
import { Skeleton } from "../../../components/ui/skeleton";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import { calendarDayFormatter, toLocalInput } from "../../../lib/time";
import { useCategories } from "../../activities/api";
import { addDays } from "../../activities/explore-filters";
import type { ProfileStats } from "../api";

const CELL = 15;
const DAYS = 20 * 7;
// 0, 1, 2, 3 and 4+ a day (tokens.css).
const HEAT = ["fill-heat-0", "fill-heat-1", "fill-heat-2", "fill-heat-3", "fill-heat-4"];
const CARD = "min-w-0 rounded-lg border border-border bg-surface p-4 md:p-5";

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
    t("profile:chart.three"),
    t("profile:chart.fourPlus"),
  ];
  return (
    <section aria-labelledby={heading} className={CARD}>
      <h2 id={heading} className="text-h2">
        {t("profile:chart.heatmap")}
      </h2>
      <p className="mt-1 text-body text-text-muted">
        {t("profile:chart.period", { count: total })}
      </p>
      <svg viewBox="0 0 369 132" className="mt-4 w-full" aria-hidden="true" focusable="false">
        {[0, 2, 4, 6].map((index) => (
          <text key={index} x="0" y={33 + index * CELL} className="fill-text-muted text-small">
            {weekdayLabel(addDays("2024-01-01", index))}
          </text>
        ))}
        {days.map(({ day, count }, index) => {
          const slot = index + firstWeekday;
          const col = Math.floor(slot / 7);
          return (
            <g key={day}>
              {day.endsWith("-01") && (
                <text x={45 + col * CELL} y="12" className="fill-text-muted text-small">
                  {monthLabel(day)}
                </text>
              )}
              <rect
                x={45 + col * CELL}
                y={23 + (slot % 7) * CELL}
                width="11"
                height="11"
                rx="2"
                className={cn("heat-enter", HEAT[Math.min(count, 4)])}
                style={{ "--column": col / 20 } as CSSProperties}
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
        className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-small text-text-muted"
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
        <summary className="cursor-pointer rounded-xs text-label focus-visible:outline-2 focus-visible:outline-ring">
          {t("profile:chart.days")}
        </summary>
        <table className="mt-2 w-full text-body">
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

type Axis = { id: string; icon: string; name: string; count: number };

/** One radar drawing: names at the axis ends on wider screens, icons on narrow ones. */
function RadarDrawing({
  axes,
  max,
  labels,
  className,
}: {
  axes: Axis[];
  max: number;
  labels: "names" | "icons";
  className: string;
}) {
  const [width, height, radius] = labels === "names" ? [480, 280, 90] : [280, 280, 96];
  const [cx, cy] = [width / 2, height / 2];
  const point = (index: number, scale: number) => {
    const angle = (index * 2 * Math.PI) / axes.length - Math.PI / 2;
    return {
      x: cx + Math.cos(angle) * radius * scale,
      y: cy + Math.sin(angle) * radius * scale,
      cos: Math.cos(angle),
      sin: Math.sin(angle),
    };
  };
  const polygon = (fraction: (index: number) => number) =>
    axes
      .map((_, index) => {
        const { x, y } = point(index, fraction(index));
        return `${x},${y}`;
      })
      .join(" ");
  const shape = axes.some((axis) => axis.count > 0);
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {[0.25, 0.5, 0.75, 1].map((scale) => (
        <polygon key={scale} points={polygon(() => scale)} className="fill-none stroke-border" />
      ))}
      {axes.map(({ id }, index) => {
        const { x, y } = point(index, 1);
        return <line key={id} x1={cx} y1={cy} x2={x} y2={y} className="stroke-border" />;
      })}
      {shape && (
        <polygon
          points={polygon((index) => axes[index].count / max)}
          className="fill-violet/20 stroke-teal stroke-2"
        />
      )}
      {axes.map(({ id, icon, name, count }, index) => {
        const dot = point(index, count / max);
        if (labels === "icons") {
          const end = point(index, 1 + 28 / radius);
          return (
            <g key={id}>
              {shape && <circle cx={dot.x} cy={dot.y} r="3" className="fill-teal" />}
              {createElement(categoryIcon(icon), {
                x: end.x - 14,
                y: end.y - 14,
                width: 28,
                height: 28,
                className: "text-text-muted",
              })}
            </g>
          );
        }
        const end = point(index, 1 + 12 / radius);
        const anchor = end.cos > 0.2 ? "start" : end.cos < -0.2 ? "end" : "middle";
        const shift = end.sin > 0.2 ? 10 : end.sin < -0.2 ? -2 : 4;
        return (
          <g key={id}>
            {shape && <circle cx={dot.x} cy={dot.y} r="3" className="fill-teal" />}
            <text
              x={end.x}
              y={end.y + shift}
              textAnchor={anchor}
              className="fill-text-muted text-small"
            >
              {name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function Radar({ counts }: { counts: ProfileStats["categories"] }) {
  const { t } = useAppTranslation();
  const heading = useId();
  const categories = useCategories();
  // Every category is an axis, in the API's order; a scale of at least 5 keeps one visit small.
  const axes: Axis[] = (categories.data ?? []).map(({ id, code, icon, name }) => ({
    id,
    icon,
    name: isCategoryCode(code) ? t(`categories:${code}`) : name,
    count: counts.reduce((sum, row) => sum + (row.category_id === id ? row.count : 0), 0),
  }));
  const max = Math.max(5, ...axes.map((axis) => axis.count));
  return (
    <section aria-labelledby={heading} className={CARD}>
      <h2 id={heading} className="text-h2">
        {t("profile:chart.radar")}
      </h2>
      <p className="mt-1 text-body text-text-muted">{t("profile:chart.allTime")}</p>
      {categories.isError ? (
        <div className="mt-4 flex flex-col items-start gap-3">
          <p role="alert" className="text-body text-text-muted">
            {t("errors:categories.loadFailed")}
          </p>
          <Button variant="outline" onClick={() => void categories.refetch()}>
            {t("common:retry")}
          </Button>
        </div>
      ) : categories.isPending ? (
        <Waiting className="mt-4" onRetry={() => void categories.refetch()}>
          <Skeleton className="h-64 rounded-md" />
        </Waiting>
      ) : (
        <>
          <RadarDrawing
            axes={axes}
            max={max}
            labels="names"
            className="mx-auto mt-2 hidden w-full max-w-xl sm:block"
          />
          <RadarDrawing
            axes={axes}
            max={max}
            labels="icons"
            className="mx-auto mt-2 w-full max-w-72 sm:hidden"
          />
          <dl className="mt-2 grid grid-cols-2 gap-2 text-body">
            {axes.map(({ id, icon, name, count }) => (
              <div
                key={id}
                className="flex min-w-0 items-center justify-between gap-2 rounded-sm bg-surface-muted px-2 py-1.5"
              >
                <dt className="flex min-w-0 items-center gap-1.5 break-words">
                  {createElement(categoryIcon(icon), {
                    "aria-hidden": true,
                    className: "size-5 shrink-0 text-text-muted",
                  })}
                  {name}
                </dt>
                <dd className="font-semibold tabular-nums">{count}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </section>
  );
}

/** The charts' place while the stats load: two cards of about their final size. */
export function ProfileChartsLoading({ onRetry }: { onRetry: () => void }) {
  return (
    <Waiting onRetry={onRetry}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-72 rounded-lg" />
        <Skeleton className="h-72 rounded-lg" />
      </div>
    </Waiting>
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
  // The radar counts all time, so no attendance there means none anywhere.
  const empty = stats.categories.every((row) => row.count === 0);
  return (
    // Top-aligned: side by side, each card keeps its own height (the radar is the taller one).
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
      {own && (
        <section aria-labelledby={rateHeading} className={`${CARD} lg:col-span-2`}>
          <h2 id={rateHeading} className="text-h2">
            {t("profile:attendanceRate.title")}
          </h2>
          {rate ? (
            <p className="mt-1 text-h2 tabular-nums">
              {new Intl.NumberFormat(locale, {
                style: "percent",
                maximumFractionDigits: 1,
              }).format(rate.rate)}
            </p>
          ) : (
            <p className="mt-1 text-body text-text-muted">
              {t("profile:attendanceRate.insufficient")}
            </p>
          )}
        </section>
      )}
      <Heatmap heatmap={stats.heatmap} locale={locale} />
      <Radar counts={stats.categories} />
      <div className="grid gap-1 text-body text-text-muted lg:col-span-2">
        {empty && (
          <p className="font-medium text-text">
            {t(own ? "profile:chart.empty" : "profile:chart.emptyOther")}
          </p>
        )}
        <p>{t("profile:chart.note")}</p>
      </div>
    </div>
  );
}
