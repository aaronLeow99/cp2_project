import { matchLocale } from "@gatherx/i18n/metadata";
import type { ReactNode } from "react";
import { SkeletonRows, Waiting } from "../../../components/common/Waiting";
import { Button } from "../../../components/ui/button";
import { useAppTranslation } from "../../../lib/i18n";
import { calendarDayFormatter, toLocalInput } from "../../../lib/time";

export function HistoryMonths<T extends { starts_at: string }>({
  rows,
  row,
  heading: Heading = "h2",
}: {
  rows: T[];
  row: (item: T) => ReactNode;
  heading?: "h2" | "h3";
}) {
  const { i18n } = useAppTranslation();
  const monthLabel = calendarDayFormatter(matchLocale(i18n.languages), {
    year: "numeric",
    month: "long",
  });
  const months = new Map<string, T[]>();
  for (const item of rows) {
    const month = toLocalInput(item.starts_at).slice(0, 7);
    const group = months.get(month);
    if (group) group.push(item);
    else months.set(month, [item]);
  }
  return (
    <div className="grid gap-5">
      {[...months].map(([month, items]) => (
        <section key={month} className="grid gap-2">
          <Heading className="text-label font-semibold text-text-muted">
            {monthLabel(`${month}-01`)}
          </Heading>
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
            {items.map(row)}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function HistoryPageState({
  pending,
  failed,
  more,
  loadingMore,
  empty,
  retry,
  next,
}: {
  pending: boolean;
  failed: boolean;
  more: boolean;
  loadingMore: boolean;
  empty: string | null;
  retry: () => void;
  next: () => void;
}) {
  const { t } = useAppTranslation();
  if (pending)
    return (
      <Waiting onRetry={retry}>
        <SkeletonRows className="h-16" />
      </Waiting>
    );
  if (failed)
    return (
      <div className="grid justify-items-start gap-2">
        <p role="alert">{t("history:loadFailed")}</p>
        <Button type="button" variant="outline" onClick={retry}>
          {t("common:retry")}
        </Button>
      </div>
    );
  if (more)
    return (
      <Button type="button" variant="outline" loading={loadingMore} onClick={next}>
        {t("profile:more")}
      </Button>
    );
  return empty ? <p className="text-text-muted">{empty}</p> : null;
}
