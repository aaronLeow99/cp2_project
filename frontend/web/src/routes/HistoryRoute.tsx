import { matchLocale } from "@gatherx/i18n/metadata";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Button } from "../components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import { useCategories } from "../features/activities/api";
import { useSession } from "../features/auth/api";
import { HistoryMonths, HistoryPageState } from "../features/history/components/HistoryMonths";
import { useProfileHistory } from "../features/profile/api";
import { useAppTranslation } from "../lib/i18n";
import { formatDateTime } from "../lib/time";
import { HostedList } from "./HostedRoute";

export function HistoryRoute() {
  const { t } = useAppTranslation();
  const session = useSession().data;
  const [params, setParams] = useSearchParams();
  if (!session?.username) return null;
  const tab = params.get("filter") === "hosting" ? "hosting" : "participation";
  return (
    <section className="mx-auto grid w-full max-w-4xl gap-5">
      <h1 className="text-h1">{t("nav:history")}</h1>
      <Tabs
        value={tab}
        onValueChange={(value) => setParams(value === "hosting" ? { filter: value } : {})}
      >
        <TabsList aria-label={t("nav:history")}>
          <TabsTrigger value="participation">{t("history:participation")}</TabsTrigger>
          <TabsTrigger value="hosting">{t("history:hosting")}</TabsTrigger>
        </TabsList>
        <TabsContent value="participation">
          <Participation key={session.id} account={session.id} username={session.username} />
        </TabsContent>
        <TabsContent value="hosting">
          <HostedList key={session.id} account={session.id} />
        </TabsContent>
      </Tabs>
    </section>
  );
}

function Participation({ account, username }: { account: string; username: string }) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale(i18n.languages);
  const [params, setParams] = useSearchParams();
  const attended = params.get("outcome") === "attended";
  const history = useProfileHistory(account, username, true);
  const categories = useCategories();
  const [now] = useState(Date.now);
  const rows = (history.data?.pages.flatMap((page) => page?.items ?? []) ?? []).filter(
    (item) =>
      item.outcome !== "hosted" &&
      (!attended || item.outcome === "attended") &&
      (item.status === "cancelled" || Date.parse(item.ends_at) <= now),
  );
  const codes = new Map((categories.data ?? []).map(({ id, code }) => [id, code]));

  return (
    <div className="grid justify-items-start gap-4 py-3">
      <label className="flex flex-wrap items-center gap-3 text-body">
        {t("history:outcomeFilter")}
        <select
          className="min-h-11 rounded-full border border-input bg-surface px-3"
          value={attended ? "attended" : "all"}
          onChange={(event) =>
            setParams(event.target.value === "attended" ? { outcome: "attended" } : {})
          }
        >
          <option value="all">{t("history:allOutcomes")}</option>
          <option value="attended">{t("profile:outcome.attended")}</option>
        </select>
      </label>
      <div className="w-full">
        <HistoryMonths
          rows={rows}
          row={(item) => (
            <li
              key={item.activity_id}
              className="flex flex-wrap items-center justify-between gap-3 p-3"
            >
              <div className="min-w-0 space-y-1">
                <Link
                  className="break-words font-semibold hover:underline"
                  to={`/a/${item.public_slug}`}
                >
                  {item.title}
                </Link>
                <p className="text-body text-text-muted">
                  <time dateTime={item.starts_at}>{formatDateTime(item.starts_at, locale)}</time>
                  {item.area_name && ` · ${item.area_name}`}
                  {item.outcome && ` · ${t(`profile:outcome.${item.outcome}`)}`}
                </p>
              </div>
              {/* The same kind of activity, in the user's browse region (ADR 0027). */}
              {codes.has(item.category_id) && (
                <Button asChild variant="outline">
                  <Link
                    to={`/explore?cat=${encodeURIComponent(codes.get(item.category_id) ?? "")}`}
                  >
                    {t("history:joinAgain")}
                  </Link>
                </Button>
              )}
            </li>
          )}
        />
      </div>
      <HistoryPageState
        pending={history.isPending}
        failed={history.isError || Boolean(history.data?.pages.includes(null))}
        more={history.hasNextPage}
        loadingMore={history.isFetchingNextPage}
        empty={rows.length === 0 ? t("history:noParticipation") : null}
        retry={() => void history.refetch()}
        next={() => void history.fetchNextPage()}
      />
    </div>
  );
}
