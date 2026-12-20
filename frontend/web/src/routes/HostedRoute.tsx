import { matchLocale } from "@gatherx/i18n/metadata";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "../components/ui/button";
import { HistoryMonths, HistoryPageState } from "../features/history/components/HistoryMonths";
import { useHosted } from "../features/manage/api";
import { useAppTranslation } from "../lib/i18n";
import { formatDateTime } from "../lib/time";

export function HostedList({ account }: { account: string }) {
  const { t } = useAppTranslation();
  const [cutoff] = useState(() => new Date().toISOString());
  return (
    <div className="grid gap-6 py-3">
      <Button asChild className="justify-self-start">
        <Link to="/create">{t("nav:create")}</Link>
      </Button>
      <HostedPeriod account={account} cutoff={cutoff} upcoming />
      <HostedPeriod account={account} cutoff={cutoff} upcoming={false} />
    </div>
  );
}

function HostedPeriod({
  account,
  cutoff,
  upcoming,
}: {
  account: string;
  cutoff: string;
  upcoming: boolean;
}) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale(i18n.languages);
  const hosted = useHosted(account, upcoming ? { from_at: cutoff } : { until_at: cutoff });
  const rows = (hosted.data?.pages.flatMap((page) => page.items) ?? []).filter(
    (item) => Date.parse(item.starts_at) >= Date.parse(cutoff) === upcoming,
  );
  return (
    <section className="grid justify-items-start gap-4">
      <h2 className="text-lg font-semibold">
        {t(upcoming ? "history:notStarted" : "history:earlier")}
      </h2>
      <div className="w-full">
        <HistoryMonths
          rows={rows}
          heading="h3"
          row={(item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <Link
                className="min-w-0 space-y-1 break-words hover:underline"
                to={`/a/${item.public_slug}/manage`}
              >
                <p className="font-semibold">{item.title}</p>
                <p className="text-sm text-text-muted">
                  <time dateTime={item.starts_at}>{formatDateTime(item.starts_at, locale)}</time>
                  {" · "}
                  {t(`activity:manage.activityStatus.${item.status}`)}
                </p>
              </Link>
              {!upcoming && item.status !== "draft" && (
                <Button asChild variant="outline">
                  <Link to={`/create?${new URLSearchParams({ from: item.public_slug })}`}>
                    {t("history:hostAgain")}
                  </Link>
                </Button>
              )}
            </li>
          )}
        />
      </div>
      <HistoryPageState
        pending={hosted.isPending}
        failed={hosted.isError}
        more={hosted.hasNextPage}
        loadingMore={hosted.isFetchingNextPage}
        empty={rows.length === 0 ? t("activity:manage.emptyHosted") : null}
        retry={() => void hosted.refetch()}
        next={() => void hosted.fetchNextPage()}
      />
    </section>
  );
}
