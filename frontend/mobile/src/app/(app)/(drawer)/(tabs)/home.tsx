// Home (A1.03), after the web's For You page and LAYOUT's Android part: the next activity when there
// is one, "Picked for you" (recommendations, with the RQ1 view and click events), then one section
// per pinned category. Search and filters live in Explore; the home area is shown in the top bar.
import { useQueryClient } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { useBottomTabBarHeight } from "expo-router/js-tabs";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, FlatList, View, type ViewToken } from "react-native";

import { useTheme } from "../../../../l0-foundations";
import { AppText, Button } from "../../../../l1-controls";
import { EmptyState, ErrorState, Notice } from "../../../../l2-compositions";
import { ActivityCard } from "../../../../l3-components/ActivityCard";
import { VerifyEmailBanner } from "../../../../l4-features/auth/VerifyEmailBanner";
import type { Recommendations } from "../../../../l4-features/discovery/api";
import { areaLabelText } from "../../../../l4-features/discovery/area-label";
import { CardCell, CardGridSkeleton, useCardGrid } from "../../../../l4-features/discovery/CardGrid";
import { NextGames, PinnedSections } from "../../../../l4-features/discovery/ForYouSections";
import { ImpressionTracker } from "../../../../l4-features/discovery/impressions";
import { discoveryApi, useActivityAreaNames, useAreaFilter, useRecommendations } from "../../../../l4-features/discovery/mobile";
import { openActivity } from "../../../../l4-features/discovery/open-activity";
import { PinsEditorButton } from "../../../../l4-features/discovery/PinsEditor";
import { useCategories } from "../../../../l4-features/onboarding/mobile";
import { openedFrom } from "../../../../l4-features/rsvp/attribution";
import { useAppTranslation } from "../../../../lib/i18n";

type Pick = Recommendations["items"][number];

/** A card is a view candidate while at least half of it is visible. */
const VIEWABILITY = { itemVisiblePercentThreshold: 50 } as const;

export default function HomeScreen() {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const { columns, gap, cardWidth } = useCardGrid();
  const client = useQueryClient();
  const barHeight = useBottomTabBarHeight();
  const [unpinned, setUnpinned] = useState<string[]>([]);
  const home = useAreaFilter(null);
  const categories = useCategories();
  const areas = useActivityAreaNames();
  const byId = new Map((categories.data ?? []).map((item) => [item.id, item]));
  const picks = useRecommendations();

  // ---- RQ1 impressions: one tracker per mount; views only while Home is on screen.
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
  const [onViewable] = useState(() => ({ changed }: { changed: ViewToken<Pick>[] }) => {
    for (const { item, isViewable } of changed) if (item.impression_id) tracker.setVisible(item.impression_id, isViewable);
  });

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["activities"] });
    void client.invalidateQueries({ queryKey: ["rsvps"] });
    void picks.refetch();
  };

  let body: ReactNode = null;
  if (picks.isPending) body = <CardGridSkeleton />;
  else if (picks.isError)
    body = (
      <ErrorState
        message={t("errors:home.recommendationsFailed")}
        retryLabel={t("common:retry")}
        busy={picks.isFetching}
        onRetry={() => void picks.refetch()}
      />
    );
  else if (picks.data.items.length === 0)
    body = (
      <EmptyState message={t("home:pickedEmpty", { area: areaLabelText(home.label, t, true) })}>
        <Button variant="outline" label={t("home:seeNearby")} accessibilityRole="link" onPress={() => router.navigate("/explore")} />
      </EmptyState>
    );

  return (
    <FlatList
      key={columns}
      numColumns={columns}
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: space.lg, paddingBottom: space.xl + barHeight, gap }}
      columnWrapperStyle={{ gap }}
      data={picks.data?.items ?? []}
      keyExtractor={(item) => item.impression_id ?? item.activity.id}
      refreshing={picks.isRefetching}
      onRefresh={refresh}
      viewabilityConfig={VIEWABILITY}
      onViewableItemsChanged={onViewable}
      ListHeaderComponent={
        <View style={{ gap: space.lg }}>
          <VerifyEmailBanner />
          <NextGames />
          <AppText variant="heading">{t("home:sections.picked")}</AppText>
          {body}
        </View>
      }
      renderItem={({ item: { activity, impression_id: impressionId } }) => (
        <CardCell width={cardWidth}>
          <ActivityCard
            activity={activity}
            category={byId.get(activity.category_id)}
            areaName={areas.get(activity.venue.area_id)}
            onOpen={() => {
              if (impressionId) tracker.click(impressionId);
              openActivity(activity.id, openedFrom("for_you", impressionId));
            }}
          />
        </CardCell>
      )}
      ListFooterComponent={
        <View style={{ gap: space.xl, paddingTop: space.lg }}>
          <View>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <AppText variant="label" accessibilityRole="header" style={{ flexShrink: 1 }}>{t("explore:pins.title")}</AppText>
              <PinsEditorButton onSaved={setUnpinned} />
            </View>
            {unpinned.length > 0 && <Notice message={t("explore:pins.unpinnedLegacy", { names: unpinned.join(", ") })} />}
          </View>
          <PinnedSections areaId={home.areaId} />
        </View>
      }
    />
  );
}
