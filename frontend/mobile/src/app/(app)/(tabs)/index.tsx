// The For You tab (A1.03a), after the web's ForYouRoute: a search entry and the home area, tabs
// For You / Nearby / This weekend / Free only, "Picked for you" (recommendations, with the RQ1
// view and click events), one section per pinned category and "Your next games". The other tabs
// list the home area's activities with "Load more". The home area is shown, not changed here.
import { useQueryClient } from "@tanstack/react-query";
import { weekendRange } from "@gatherx/i18n/time";
import { router, useFocusEffect } from "expo-router";
import MapPin from "lucide-react-native/icons/map-pin";
import { createElement, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState, FlatList, ScrollView, View, type ViewToken } from "react-native";

import { VerifyEmailBanner } from "../../../l4-features/auth/VerifyEmailBanner";
import { ActivityCard } from "../../../l3-components/ActivityCard";
import { openActivity } from "../../../l4-features/discovery/BrowseList";
import { PinsEditorButton } from "../../../l4-features/discovery/PinsEditor";
import { Empty, Failed, NextGames, PinnedSections, Section } from "../../../l4-features/discovery/ForYouSections";
import { areaLabelText } from "../../../l4-features/discovery/area-label";
import type { Activity } from "../../../l4-features/discovery/api";
import type { ActivityFilters } from "../../../l4-features/discovery/explore-filters";
import { ImpressionTracker } from "../../../l4-features/discovery/impressions";
import {
  discoveryApi,
  useActivityAreaNames,
  useActivityFeed,
  useAreaFilter,
  useRecommendations,
} from "../../../l4-features/discovery/mobile";
import { useCategories } from "../../../l4-features/onboarding/mobile";
import { useAppTranslation } from "../../../lib/i18n";
import { useTheme } from "../../../l0-foundations";
import { AppText, Button, Loading } from "../../../l1-controls";
import { Notice } from "../../../l2-compositions";

const TABS = ["forYou", "nearby", "thisWeekend", "free"] as const;
type Tab = (typeof TABS)[number];
type FeedTab = Exclude<Tab, "forYou">;
const FEED_PAGE = 20;
const VIEWABILITY = { itemVisiblePercentThreshold: 50 } as const;

/** A card in the list: a recommendation has an impression id, a plain listing does not. */
type Entry = { activity: Activity; impressionId: string | null };

export default function ForYouScreen() {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const client = useQueryClient();
  const [tab, setTab] = useState<Tab>("forYou");
  const [unpinned, setUnpinned] = useState<string[]>([]);
  const home = useAreaFilter(null);
  const categories = useCategories();
  const areas = useActivityAreaNames();
  const byId = new Map((categories.data ?? []).map((item) => [item.id, item]));
  const areaName = areaLabelText(home.label, t, true);

  // Fixed per mount so the feed's query key stays stable while the screen is open.
  const [weekend] = useState(() => weekendRange(new Date()));
  const filters: ActivityFilters = { area_id: home.areaId };
  if (tab === "thisWeekend") {
    filters.from_at = weekend.from;
    filters.until_at = weekend.until;
  }
  if (tab === "free") filters.price = "free";
  const feed = useActivityFeed(filters, FEED_PAGE, tab !== "forYou" && home.ready);
  const picks = useRecommendations();

  // ---- RQ1 impressions: one tracker per mount; views only while this tab is on screen.
  const [tracker] = useState(() => new ImpressionTracker((events) => discoveryApi.sendEvents(events)));
  useEffect(() => tracker.start(), [tracker]);
  const focused = useRef(false);
  const active = useRef(AppState.currentState === "active");
  const sync = useCallback(() => tracker.setForeground(focused.current && active.current), [tracker]);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      sync();
      return () => {
        focused.current = false;
        sync();
      };
    }, [sync]),
  );
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      active.current = state === "active";
      sync();
    });
    return () => subscription.remove();
  }, [sync]);

  const entries: Entry[] = useMemo(() => {
    if (tab === "forYou") return (picks.data?.items ?? []).map((item) => ({ activity: item.activity, impressionId: item.impression_id ?? null }));
    return (feed.data?.pages.flatMap((page) => page.items) ?? []).map((activity) => ({ activity, impressionId: null }));
  }, [tab, picks.data, feed.data]);

  // A card is a view candidate while at least half of it is visible; leaving For You for another
  // tab drops the candidates.
  const [onViewable] = useState(() => ({ changed }: { changed: ViewToken<Entry>[] }) => {
    for (const { item, isViewable } of changed) if (item.impressionId) tracker.setVisible(item.impressionId, isViewable);
  });
  const pickedIds = useMemo(() => (picks.data?.items ?? []).flatMap((item) => (item.impression_id ? [item.impression_id] : [])), [picks.data]);
  useEffect(() => {
    if (tab !== "forYou") for (const id of pickedIds) tracker.setVisible(id, false);
  }, [tab, tracker, pickedIds]);

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["activities"] });
    void client.invalidateQueries({ queryKey: ["rsvps", "upcoming"] });
    if (tab === "forYou") void picks.refetch();
  };
  const refreshing = tab === "forYou" ? picks.isRefetching : feed.isRefetching && !feed.isFetchingNextPage;

  let body: ReactNode = null;
  if (tab === "forYou") {
    if (picks.isPending) body = <Loading label={t("explore:loading")} />;
    else if (picks.isError) body = <Failed message={t("errors:home.recommendationsFailed")} onRetry={() => void picks.refetch()} />;
    else if (entries.length === 0)
      body = (
        <Empty>
          <AppText variant="muted" style={{ textAlign: "center" }}>{t("home:pickedEmpty", { area: areaName })}</AppText>
          <Button label={t("home:seeNearby")} onPress={() => setTab("nearby")} />
        </Empty>
      );
  } else if (feed.isPending && home.ready) body = <Loading label={t("explore:loading")} />;
  else if (feed.isError && !feed.data) body = <Failed message={t("errors:home.listFailed")} onRetry={() => void feed.refetch()} />;
  else if (feed.isSuccess && entries.length === 0)
    body = (
      <Empty>
        <AppText variant="muted" style={{ textAlign: "center" }}>{t(`home:feedEmpty.${tab as FeedTab}`, { area: areaName })}</AppText>
      </Empty>
    );

  const header = (
    <View style={{ gap: space.lg }}>
      <VerifyEmailBanner />
      <View style={{ gap: space.sm }}>
        <Button label={t("home:search.placeholder")} accessibilityLabel={t("home:search.label")} onPress={() => router.push("/search")} />
        <View
          accessible
          accessibilityLabel={`${t("home:regionLabel")}: ${areaName}`}
          style={{ flexDirection: "row", alignItems: "center", gap: space.sm, alignSelf: "flex-start" }}
        >
          {createElement(MapPin, { size: 16, color: colors.textMuted })}
          <AppText variant="muted">{areaLabelText(home.label, t)}</AppText>
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" contentContainerStyle={{ gap: space.sm }}>
        {TABS.map((value) => (
          <Button
            key={value}
            label={value === "forYou" ? t("nav:forYou") : t(`home:tabs.${value}`)}
            selected={tab === value}
            accessibilityRole="tab"
            onPress={() => setTab(value)}
          />
        ))}
      </ScrollView>
      {tab === "forYou" ? <Section title={t("home:sections.picked")}>{body}</Section> : body}
    </View>
  );

  const footer =
    tab === "forYou" ? (
      <View style={{ gap: space.xl, paddingTop: space.md }}>
        <View style={{ gap: space.sm }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
            <AppText variant="label" accessibilityRole="header" style={{ flexShrink: 1 }}>{t("explore:pins.title")}</AppText>
            <PinsEditorButton onSaved={setUnpinned} />
          </View>
          {unpinned.length > 0 && <Notice message={t("explore:pins.unpinnedLegacy", { names: unpinned.join(", ") })} />}
        </View>
        <PinnedSections areaId={home.areaId} />
        <NextGames />
      </View>
    ) : (
      <View style={{ gap: space.md }}>
        {feed.hasNextPage && (
          <Button
            label={t(feed.isFetchingNextPage ? "common:loadingMore" : "home:loadMore")}
            disabled={feed.isFetching}
            onPress={() => void feed.fetchNextPage()}
          />
        )}
      </View>
    );

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: space.xl, gap: space.xl }}
      keyboardShouldPersistTaps="handled"
      data={entries}
      keyExtractor={({ activity, impressionId }) => impressionId ?? activity.id}
      refreshing={refreshing}
      onRefresh={refresh}
      viewabilityConfig={VIEWABILITY}
      onViewableItemsChanged={onViewable}
      ListHeaderComponent={header}
      renderItem={({ item }) => (
        <ActivityCard
          activity={item.activity}
          category={byId.get(item.activity.category_id)}
          areaName={areas.get(item.activity.venue.area_id)}
          onOpen={() => {
            if (item.impressionId) tracker.click(item.impressionId);
            openActivity(item.activity.id);
          }}
        />
      )}
      ListFooterComponent={footer}
    />
  );
}
