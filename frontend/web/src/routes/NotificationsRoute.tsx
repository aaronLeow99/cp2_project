import { useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Button } from "../components/ui/button";
import { Skeleton } from "../components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import { errorKey } from "../lib/errors";
import { useAppTranslation } from "../lib/i18n";
import { useSession } from "../features/auth/api";
import {
  readAllNotifications,
  refreshNotifications,
  useNotifications,
} from "../features/notifications/api";
import { NotificationRow } from "../features/notifications/components/NotificationRow";

const TABS = ["all", "unread", "reminders"] as const;
type Tab = (typeof TABS)[number];

/**
 * The account's in-app notifications, newest first. The tab is kept in the URL and the
 * Reminders tab uses a filtered feed. The text of each row is made from its kind. The
 * list reads again on focus, on reconnect and when a notification arrives, so a second browser
 * shows the same read state as soon as it is looked at.
 */
export function NotificationsRoute() {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const account = useSession().data?.id;
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.find((value) => value === params.get("tab")) ?? "all";
  const list = useNotifications(tab === "reminders");
  const [marking, setMarking] = useState(false);
  const [markFailed, setMarkFailed] = useState(false);

  const all = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);
  const unreadCount = list.data?.pages[0]?.unread_count ?? 0;
  const shown = tab === "unread" ? all.filter((item) => item.read_at === null) : all;

  async function markAll() {
    if (!account || marking) return;
    setMarking(true);
    setMarkFailed(false);
    try {
      await readAllNotifications(client, account);
      await refreshNotifications(client, account);
    } catch {
      setMarkFailed(true);
    } finally {
      setMarking(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-2xl font-bold">{t("notifications:title")}</h1>
          {list.isSuccess && (
            <p role="status" className="text-sm text-text-muted">
              {unreadCount > 0
                ? t("notifications:unreadSummary", { count: unreadCount })
                : t("notifications:caughtUp")}
            </p>
          )}
        </div>
        <Button
          variant="outline"
          size="sm"
          aria-disabled={unreadCount === 0 || marking || undefined}
          onClick={() => {
            if (unreadCount > 0) void markAll();
          }}
        >
          {marking ? t("notifications:markingAll") : t("notifications:markAll")}
        </Button>
      </header>
      {markFailed && (
        <p role="alert" className="text-sm text-danger">
          {t("notifications:markAllFailed")}
        </p>
      )}

      <Tabs
        value={tab}
        onValueChange={(next) => {
          const keep = new URLSearchParams(params);
          if (next === "all") keep.delete("tab");
          else keep.set("tab", next);
          setParams(keep, { replace: true });
        }}
      >
        <TabsList aria-label={t("notifications:tabs.label")}>
          {TABS.map((value) => (
            <TabsTrigger key={value} value={value}>
              {t(`notifications:tabs.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value={tab} className="flex flex-col gap-2">
          {list.isPending && (
            <div className="flex flex-col gap-2" aria-hidden="true">
              <Skeleton className="h-16 rounded-2xl" />
              <Skeleton className="h-16 rounded-2xl" />
              <Skeleton className="h-16 rounded-2xl" />
            </div>
          )}
          {list.isError && (
            <div className="flex flex-col items-start gap-2">
              <p role="alert">{t(errorKey(list.error, "notifications:failed"))}</p>
              <Button variant="outline" size="sm" onClick={() => void list.refetch()}>
                {t("common:retry")}
              </Button>
            </div>
          )}
          {list.isSuccess && shown.length === 0 && (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-surface p-8 text-center">
              <Bell aria-hidden="true" className="size-10 text-text-muted" />
              <h2 className="font-display text-lg font-bold">
                {tab === "reminders"
                  ? t("notifications:empty.remindersTitle")
                  : tab === "unread" && all.length > 0
                    ? t("notifications:empty.unreadTitle")
                    : t("notifications:empty.title")}
              </h2>
              <p className="text-sm text-text-muted">
                {tab === "reminders"
                  ? t("notifications:empty.remindersBody")
                  : tab === "unread" && all.length > 0
                    ? t("notifications:empty.unreadBody")
                    : t("notifications:empty.body")}
              </p>
              {all.length === 0 && tab !== "reminders" && (
                <Button asChild>
                  <Link to="/explore">{t("notifications:empty.cta")}</Link>
                </Button>
              )}
            </div>
          )}
          {account && shown.length > 0 && (
            <ul className="flex flex-col gap-1">
              {shown.map((item) => (
                <NotificationRow key={item.id} item={item} account={account} />
              ))}
            </ul>
          )}
          {list.hasNextPage && (
            <Button
              variant="ghost"
              size="sm"
              disabled={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              {t("notifications:more")}
            </Button>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
