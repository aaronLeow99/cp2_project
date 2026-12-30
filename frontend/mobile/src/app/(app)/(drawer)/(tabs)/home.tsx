// Home (A1.03), after the web's Home (ui-spec 8.1 and 11, D-39) and LAYOUT's Android part: the next
// activity when there is one, For You (recommendations, with the RQ1 view and click events), then one
// section per category that has an activity. Both are in the browse region, which the top bar shows and
// changes. Search and filters live in Explore.
import { useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useBottomTabBarHeight } from "expo-router/js-tabs";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, FlatList, View, type ViewToken } from "react-native";

import { useTheme } from "../../../../l0-foundations";
import { AppText, Button } from "../../../../l1-controls";
import { EmptyState, ErrorState } from "../../../../l2-compositions";
import { ActivityCard } from "../../../../l3-components/ActivityCard";
import { VerifyEmailBanner } from "../../../../l4-features/auth/VerifyEmailBanner";
import type { Recommendations } from "../../../../l4-features/discovery/api";
import { openActivitySheet, useActivitySheet } from "../../../../l4-features/discovery/activity-sheet";
import { regionIsEmpty } from "../../../../l4-features/discovery/browse-region";
import { useBrowseRegionSheet } from "../../../../l4-features/discovery/BrowseRegionSheet";
import { CardCell, CardGridSkeleton, useCardGrid } from "../../../../l4-features/discovery/CardGrid";
import { CategorySections, NextGames, SECTION_SIZE } from "../../../../l4-features/discovery/ForYouSections";
import { ImpressionTracker } from "../../../../l4-features/discovery/impressions";
import { discoveryApi, useActivityAreaNames, useHomeSections, useRecommendations } from "../../../../l4-features/discovery/mobile";
import { useBrowseRegion } from "../../../../l4-features/discovery/use-browse-region";
import { useCategories } from "../../../../l4-features/onboarding/mobile";
import { ActivityPicture } from "../../../../l4-features/photo/ActivityPicture";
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
  const region = useBrowseRegion();
  const { show: chooseRegion, sheet } = useBrowseRegionSheet();
  const sections = useHomeSections(SECTION_SIZE);
  const categories = useCategories();
  const areas = useActivityAreaNames();
  const byId = new Map((categories.data ?? []).map((item) => [item.id, item]));
  const picks = useRecommendations();

  // ---- RQ1 impressions: one tracker per mount; views only while Home is on screen.
  const [tracker] = useState(() => new ImpressionTracker((events) => discoveryApi.sendEvents(events)));
  useEffect(() => tracker.start(), [tracker]);
  const focused = useRef(false);
  const active = useRef(AppState.currentState === "active");
  const sync = useCallback(() => tracker.setForeground(focused.current && active.current && !useActivitySheet.getState().open), [tracker]);
  // While the activity's sheet lies over the cards none of them is seen (the web's `covered`). Listened to, not
  // rendered: drawing every card again would hold the sheet back.
  useEffect(() => useActivitySheet.subscribe(sync), [sync]);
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

  const noPicks = picks.data?.items.length === 0;
  let body: ReactNode = null;
  // The sections say whether nothing at all is planned here, or only nothing for the interests.
  if (picks.isPending || (noPicks && sections.isPending)) body = <CardGridSkeleton />;
  else if (picks.isError)
    body = (
      <ErrorState
        message={t("errors:home.recommendationsFailed")}
        retryLabel={t("common:retry")}
        busy={picks.isFetching}
        onRetry={() => void picks.refetch()}
      />
    );
  else if (noPicks)
    body = (
      <EmptyState
        message={t(regionIsEmpty(sections.data) ? "app:region.empty" : "app:region.emptyInterests", { region: region?.full ?? t("app:region.yours") })}
      >
        <Button variant="outline" label={t("app:region.change")} onPress={chooseRegion} />
      </EmptyState>
    );

  return (
    <>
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
            <AppText variant="heading">{t("nav:forYou")}</AppText>
            {body}
          </View>
        }
        renderItem={({ item: { activity, impression_id: impressionId } }) => (
          <CardCell width={cardWidth}>
            <ActivityCard
              activity={activity}
              category={byId.get(activity.category_id)}
              picture={<ActivityPicture activity={activity} icon={byId.get(activity.category_id)?.icon} />}
              areaName={areas.get(activity.venue.area_id)}
              onOpen={() => {
                if (impressionId) tracker.click(impressionId);
                openActivitySheet(activity, openedFrom("for_you", impressionId));
              }}
            />
          </CardCell>
        )}
        ListFooterComponent={
          <View style={{ gap: space.xl, paddingTop: space.lg }}>
            <CategorySections />
          </View>
        }
      />
      {sheet}
    </>
  );
}
