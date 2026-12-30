// Notifications (A1.06), after the web's NotificationsRoute: All, Unread or Reminders, newest first,
// and "Mark all as read". It reads again on return to the app, on reconnect and when one arrives.
import { router } from "expo-router";
import { useBottomTabBarHeight } from "expo-router/js-tabs";
import { useState } from "react";
import { FlatList, View } from "react-native";

import { useTheme } from "../../../../l0-foundations";
import { AppText, Button, Skeleton } from "../../../../l1-controls";
import { EmptyState, ErrorState, Notice, PullToRefresh, Tabs } from "../../../../l2-compositions";
import { emptyState, type InboxTab } from "../../../../l4-features/notifications/inbox";
import { NotificationRow } from "../../../../l4-features/notifications/NotificationRow";
import { useMarkRead, useNotifications } from "../../../../l4-features/notifications/use-notifications";
import { errorKey } from "../../../../lib/errors";
import { useAppTranslation } from "../../../../lib/i18n";

const TABS: readonly InboxTab[] = ["all", "unread", "reminders"];
const EMPTY = {
  all: ["notifications:empty.title", "notifications:empty.body"],
  unread: ["notifications:empty.unreadTitle", "notifications:empty.unreadBody"],
  reminders: ["notifications:empty.remindersTitle", "notifications:empty.remindersBody"],
} as const;

export default function NotificationsScreen() {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const barHeight = useBottomTabBarHeight();
  const [tab, setTab] = useState<InboxTab>("all");
  const list = useNotifications(tab === "reminders");
  const mark = useMarkRead();
  const [pulled, setPulled] = useState(false);
  if (pulled && !list.isRefetching) setPulled(false);

  const loaded = list.data?.pages.flatMap((page) => page.items) ?? [];
  const unread = list.data?.pages[0]?.unread_count ?? 0;
  const shown = tab === "unread" ? loaded.filter((item) => item.read_at === null) : loaded;
  const empty = list.isSuccess ? emptyState(tab, loaded.length, shown.length, unread, list.hasNextPage) : null;

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingBottom: barHeight + space.xl, gap: space.xs }}
      data={shown}
      keyExtractor={(item) => item.id}
      refreshControl={
        <PullToRefresh
          refreshing={pulled}
          onRefresh={() => {
            setPulled(true);
            void list.refetch();
          }}
        />
      }
      renderItem={({ item }) => (
        <View style={{ paddingHorizontal: space.sm }}>
          <NotificationRow item={item} onOpened={(id) => mark.one.mutate(id)} />
        </View>
      )}
      ListHeaderComponent={
        <View style={{ gap: space.md, paddingBottom: space.sm }}>
          <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
              <View style={{ flexShrink: 1 }}>
                <AppText variant="title">{t("notifications:title")}</AppText>
                {list.data && (
                  <AppText variant="muted" accessibilityLiveRegion="polite">
                    {unread > 0 ? t("notifications:unreadSummary", { count: unread }) : t("notifications:caughtUp")}
                  </AppText>
                )}
              </View>
              <Button
                variant="outline"
                label={t(mark.all.isPending ? "notifications:markingAll" : "notifications:markAll")}
                disabled={unread === 0}
                pending={mark.all.isPending}
                onPress={() => mark.all.mutate()}
              />
            </View>
            <Notice tone="error" message={mark.all.isError ? t("notifications:markAllFailed") : ""} />
          </View>
          <Tabs
            items={TABS.map((key) => ({ key, label: t(`notifications:tabs.${key}`) }))}
            value={tab}
            onChange={(key) => setTab(TABS.find((known) => known === key) ?? "all")}
          />
          <View style={{ paddingHorizontal: space.lg, gap: space.sm }}>
            {list.isPending && [0, 1, 2].map((key) => <Skeleton key={key} style={{ height: 64 }} />)}
            {list.isError && !list.data && (
              <ErrorState message={t(errorKey(list.error, "notifications:failed"))} retryLabel={t("common:retry")} busy={list.isFetching} onRetry={() => void list.refetch()} />
            )}
            {empty && (
              <>
                <AppText variant="heading">{t(EMPTY[empty][0])}</AppText>
                <EmptyState message={t(EMPTY[empty][1])}>
                  {empty === "all" && (
                    <Button variant="outline" accessibilityRole="link" label={t("notifications:empty.cta")} onPress={() => router.navigate("/explore")} />
                  )}
                </EmptyState>
              </>
            )}
          </View>
        </View>
      }
      ListFooterComponent={
        list.hasNextPage ? (
          <View style={{ gap: space.sm, paddingTop: space.md, paddingHorizontal: space.lg }}>
            <Button variant="outline" label={t("notifications:more")} pending={list.isFetchingNextPage} onPress={() => void list.fetchNextPage()} />
            {list.isFetchNextPageError && <Notice tone="error" message={t("notifications:failed")} />}
          </View>
        ) : null
      }
    />
  );
}
