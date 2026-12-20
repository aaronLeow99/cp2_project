import { matchLocale } from "@gatherx/i18n/metadata";
import { Link } from "react-router";
import { Button } from "../components/ui/button";
import { useSession } from "../features/auth/api";
import { useHosted } from "../features/manage/api";
import { useAppTranslation } from "../lib/i18n";
import { formatDateTime } from "../lib/time";

export function HostedRoute() {
  const account = useSession().data?.id;
  return account ? <HostedList key={account} account={account} /> : null;
}

function HostedList({ account }: { account: string }) {
  const { t, i18n } = useAppTranslation();
  const hosted = useHosted(account);
  const items = hosted.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <section className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold">{t("activity:manage.hosted")}</h1>
        <Button asChild>
          <Link to="/create">{t("nav:create")}</Link>
        </Button>
      </div>
      {hosted.isPending && <p role="status">{t("common:loading")}</p>}
      {hosted.isError && (
        <div className="flex items-center gap-3">
          <p role="alert">{t("activity:manage.failed")}</p>
          <Button variant="outline" onClick={() => void hosted.refetch()}>
            {t("common:retry")}
          </Button>
        </div>
      )}
      {hosted.isSuccess && !items.length && <p>{t("activity:manage.emptyHosted")}</p>}
      {items.length > 0 && (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
          {items.map((activity) => (
            <li key={activity.id}>
              <Link
                className="flex min-h-16 flex-col justify-center rounded-lg px-4 py-2 hover:bg-glass-fill focus-visible:outline-ring"
                to={"/a/" + activity.public_slug + "/manage"}
              >
                <span className="font-medium">{activity.title}</span>
                <span className="text-sm text-text-muted">
                  {formatDateTime(activity.starts_at, matchLocale(i18n.languages))} ·{" "}
                  {t(`activity:manage.activityStatus.${activity.status}`)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {hosted.hasNextPage && (
        <Button variant="outline" onClick={() => void hosted.fetchNextPage()}>
          {t("activity:manage.more")}
        </Button>
      )}
    </section>
  );
}
