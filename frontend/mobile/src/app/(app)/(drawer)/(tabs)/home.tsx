// The Home tab (A1.03a, reshaped by the app shell, 2026-12-22), after the web's For You page. A
// sticky frosted-glass tab row sits over the list: For You, the user's pinned categories and a "+"
// that opens the pins editor. For You shows "Picked for you" (recommendations, with the RQ1 view and
// click events), one section per pinned category and "Your next games"; a category tab lists that
// category's activities in the home area with "Load more". Search lives in Explore. The home area
// is shown, not changed here.
import { isCategoryCode } from "@gatherx/i18n/metadata";
import { useQueryClient } from "@tanstack/react-query";
import { BlurTargetView } from "expo-blur";
import { router, useFocusEffect } from "expo-router";
import MapPin from "lucide-react-native/icons/map-pin";
import Plus from "lucide-react-native/icons/plus";
import { createElement, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState, FlatList, Pressable, View, type ViewToken } from "react-native";

import { VerifyEmailBanner } from "../../../../l4-features/auth/VerifyEmailBanner";
import { ActivityCard } from "../../../../l3-components/ActivityCard";
import { openActivity } from "../../../../l4-features/discovery/BrowseList";
import { usePinsEditor } from "../../../../l4-features/discovery/PinsEditor";
import { Empty, Failed, NextGames, PinnedSections, Section } from "../../../../l4-features/discovery/ForYouSections";
import { areaLabelText } from "../../../../l4-features/discovery/area-label";
import type { Activity } from "../../../../l4-features/discovery/api";
import type { ActivityFilters } from "../../../../l4-features/discovery/explore-filters";
import { ImpressionTracker } from "../../../../l4-features/discovery/impressions";
import {
  discoveryApi,
  useActivityAreaNames,
  useActivityFeed,
  useAreaFilter,
  useCategoryPrefs,
  useRecommendations,
} from "../../../../l4-features/discovery/mobile";
import { useCategories } from "../../../../l4-features/onboarding/mobile";
import { useAppTranslation } from "../../../../lib/i18n";
import { useTheme } from "../../../../l0-foundations";
import { AppText, Button, Loading } from "../../../../l1-controls";
import { GlassBar, Notice, Tabs } from "../../../../l2-compositions";

const FOR_YOU = "forYou";
const FEED_PAGE = 20;
/** The glass row: 44 dp pills with 8 dp above and below. */
const TAB_ROW = 60;
const VIEWABILITY = { itemVisiblePercentThreshold: 50 } as const;

/** A card in the list: a recommendation has an impression id, a plain listing does not. */
type Entry = { activity: Activity; impressionId: string | null };

export default function ForYouScreen() {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const client = useQueryClient();
  const [chosen, setChosen] = useState(FOR_YOU);
  const [unpinned, setUnpinned] = useState<string[]>([]);
  const blurTarget = useRef<View>(null);
  const prefs = useCategoryPrefs();
  const editor = usePinsEditor(setUnpinned);
  const home = useAreaFilter(null);
  const categories = useCategories();
  const areas = useActivityAreaNames();
  const byId = new Map((categories.data ?? []).map((item) => [item.id, item]));
  const areaName = areaLabelText(home.label, t, true);

  // The tabs: For You, then the pinned categories in their saved order.
  const pinned = (prefs.data?.category_ids ?? []).flatMap((id) => byId.get(id) ?? []);
  const categoryName = (item: { code: string; name: string }) => (isCategoryCode(item.code) ? t(`categories:${item.code}`) : item.name);
  const items = [{ key: FOR_YOU, label: t("nav:forYou") }, ...pinned.map((item) => ({ key: item.id, label: categoryName(item) }))];
  // A category that is no longer pinned (just edited) falls back to For You.
  const tab = items.some((item) => item.key === chosen) ? chosen : FOR_YOU;
  const category = tab === FOR_YOU ? undefined : byId.get(tab);

  const filters: ActivityFilters = { area_id: home.areaId };
  if (category) filters.category_id = category.id;
  const feed = useActivityFeed(filters, FEED_PAGE, tab !== FOR_YOU && home.ready);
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
    if (tab === FOR_YOU) return (picks.data?.items ?? []).map((item) => ({ activity: item.activity, impressionId: item.impression_id ?? null }));
    return (feed.data?.pages.flatMap((page) => page.items) ?? []).map((activity) => ({ activity, impressionId: null }));
  }, [tab, picks.data, feed.data]);

  // A card is a view candidate while at least half of it is visible; leaving For You for another
  // tab drops the candidates.
  const [onViewable] = useState(() => ({ changed }: { changed: ViewToken<Entry>[] }) => {
    for (const { item, isViewable } of changed) if (item.impressionId) tracker.setVisible(item.impressionId, isViewable);
  });
  const pickedIds = useMemo(() => (picks.data?.items ?? []).flatMap((item) => (item.impression_id ? [item.impression_id] : [])), [picks.data]);
  useEffect(() => {
    if (tab !== FOR_YOU) for (const id of pickedIds) tracker.setVisible(id, false);
  }, [tab, tracker, pickedIds]);

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["activities"] });
    void client.invalidateQueries({ queryKey: ["rsvps", "upcoming"] });
    if (tab === FOR_YOU) void picks.refetch();
  };
  const refreshing = tab === FOR_YOU ? picks.isRefetching : feed.isRefetching && !feed.isFetchingNextPage;

  let body: ReactNode = null;
  if (tab === FOR_YOU) {
    if (picks.isPending) body = <Loading label={t("explore:loading")} />;
    else if (picks.isError) body = <Failed message={t("errors:home.recommendationsFailed")} onRetry={() => void picks.refetch()} />;
    else if (entries.length === 0)
      body = (
        <Empty>
          <AppText variant="muted" style={{ textAlign: "center" }}>{t("home:pickedEmpty", { area: areaName })}</AppText>
          <Button label={t("home:seeNearby")} accessibilityRole="link" onPress={() => router.navigate("/explore")} />
        </Empty>
      );
  } else if (feed.isPending && home.ready) body = <Loading label={t("explore:loading")} />;
  else if (feed.isError && !feed.data) body = <Failed message={t("errors:home.listFailed")} onRetry={() => void feed.refetch()} />;
  else if (feed.isSuccess && entries.length === 0)
    body = (
      <Empty>
        <AppText variant="muted" style={{ textAlign: "center" }}>{t("home:feedEmpty.nearby", { area: areaName })}</AppText>
      </Empty>
    );

  const header = (
    <View style={{ gap: space.lg }}>
      <VerifyEmailBanner />
      <View style={{ gap: space.sm }}>
        <View
          accessible
          accessibilityLabel={`${t("home:regionLabel")}: ${areaName}`}
          style={{ flexDirection: "row", alignItems: "center", gap: space.sm, alignSelf: "flex-start" }}
        >
          {createElement(MapPin, { size: 16, color: colors.textMuted })}
          <AppText variant="muted">{areaLabelText(home.label, t)}</AppText>
        </View>
      </View>
      {tab === FOR_YOU ? <Section title={t("home:sections.picked")}>{body}</Section> : body}
    </View>
  );

  const footer =
    tab === FOR_YOU ? (
      <View style={{ gap: space.xl, paddingTop: space.md }}>
        <View style={{ gap: space.sm }}>
          <AppText variant="label" accessibilityRole="header">{t("explore:pins.title")}</AppText>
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

  const plus = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("explore:pins.edit")}
      disabled={!editor.ready}
      onPress={editor.show}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: 22,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: pressed ? colors.primarySoft : colors.surface,
        alignItems: "center",
        justifyContent: "center",
        opacity: editor.ready ? 1 : 0.5,
      })}
    >
      {createElement(Plus, { size: 22, color: colors.text })}
    </Pressable>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <BlurTargetView ref={blurTarget} style={{ flex: 1 }}>
        <FlatList
          style={{ backgroundColor: colors.bg }}
          contentContainerStyle={{ paddingHorizontal: space.xl, paddingBottom: space.xl, paddingTop: TAB_ROW + space.md, gap: space.xl }}
          progressViewOffset={TAB_ROW}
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
      </BlurTargetView>
      <GlassBar target={blurTarget} style={{ position: "absolute", top: 0, left: 0, right: 0 }}>
        <View style={{ height: TAB_ROW, justifyContent: "center" }}>
          <Tabs items={items} value={tab} onChange={setChosen} trailing={plus} />
        </View>
      </GlassBar>
      {editor.sheet}
    </View>
  );
}
