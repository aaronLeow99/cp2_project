import type { Locale } from "@gatherx/i18n/metadata";
import { ChevronRight, Users } from "lucide-react";
import { Link } from "react-router";
import { Button } from "../../../components/ui/button";
import { useAppTranslation } from "../../../lib/i18n";
import { formatBadge, formatDateTime } from "../../../lib/time";
import { isCategoryCode, useCategories, type Activity } from "../../activities/api";
import type { HistoryItem } from "../api";

const ROW =
  "flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-surface-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

export function ProfileGroups({ items, locale }: { items: Activity[]; locale: Locale }) {
  const { t } = useAppTranslation();
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <h2 className="p-4 font-display text-xl font-semibold">{t("profile:upcoming")}</h2>
      {items.length === 0 ? (
        <p className="px-4 pb-5 text-text-muted">{t("profile:noGroups")}</p>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((item) => (
            <li key={item.id}>
              <Link to={`/a/${item.public_slug}`} className={ROW}>
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface-muted">
                  <Users className="size-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 break-words">
                  <strong className="block font-medium">{item.title}</strong>
                  <time className="text-sm text-text-muted" dateTime={item.starts_at}>
                    {formatDateTime(item.starts_at, locale)}
                  </time>
                </span>
                <ChevronRight className="size-5 shrink-0 text-text-muted" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ProfileHistory({
  items,
  own,
  locale,
  more,
  loadingMore,
  loadMore,
}: {
  items: HistoryItem[];
  own: boolean;
  locale: Locale;
  more: boolean;
  loadingMore: boolean;
  loadMore: () => void;
}) {
  const { t } = useAppTranslation();
  const { data: categories } = useCategories();
  const names = new Map(
    categories?.map(({ id, code, name }) => [
      id,
      isCategoryCode(code) ? t(`categories:${code}`) : name,
    ]),
  );
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <h2 className="p-4 font-display text-xl font-semibold">{t("profile:recent")}</h2>
      {items.length === 0 ? (
        <p className="px-4 pb-5 text-text-muted">{t("profile:noHistory")}</p>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((item) => {
            const date = formatBadge(item.starts_at, locale);
            return (
              <li key={item.activity_id}>
                <Link to={`/a/${item.public_slug}`} className={ROW}>
                  <span
                    aria-hidden="true"
                    className="flex size-11 shrink-0 flex-col items-center justify-center rounded-lg bg-surface-muted text-xs"
                  >
                    <span className="font-semibold">{date.day}</span>
                    <span>{date.month}</span>
                  </span>
                  <span className="min-w-0 flex-1 break-words">
                    <strong className="block font-medium">{item.title}</strong>
                    <time dateTime={item.starts_at} className="text-sm text-text-muted">
                      {formatDateTime(item.starts_at, locale)}
                    </time>
                    {names.has(item.category_id) && (
                      <span className="block text-sm text-text-muted">
                        {names.get(item.category_id)}
                      </span>
                    )}
                  </span>
                  {own && item.outcome && (
                    <span className="max-w-28 shrink-0 rounded-full bg-surface-muted px-2 py-1 text-xs text-text-muted">
                      {t(`profile:outcome.${item.outcome}`)}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {more && (
        <div className="p-4">
          <Button variant="outline" onClick={loadMore} loading={loadingMore}>
            {t("profile:more")}
          </Button>
        </div>
      )}
    </section>
  );
}
