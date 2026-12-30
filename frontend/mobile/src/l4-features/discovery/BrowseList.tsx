// The cards of a browse list (Explore), soonest first, 20 per page with "Load more", after the web's
// ActivityResults. The screen's own controls go in `header`.
import { useState, type ReactNode } from "react";
import { FlatList, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button } from "../../l1-controls";
import { ErrorState, Notice, PullToRefresh } from "../../l2-compositions";
import { ActivityCard, type CardCategory } from "../../l3-components/ActivityCard";
import { useAppTranslation } from "../../lib/i18n";
import { ActivityPicture } from "../photo/ActivityPicture";
import type { OpenedFrom } from "../rsvp/attribution";
import { openActivitySheet } from "./activity-sheet";
import { CardCell, CardGridSkeleton, useCardGrid } from "./CardGrid";
import { useActivityAreaNames, type ActivityFeed } from "./mobile";

type Props = {
  feed: ActivityFeed;
  categories: ReadonlyMap<string, CardCategory>;
  /** Shown when nothing matches. */
  empty: ReactNode;
  header: ReactNode;
  /** Where a card says it was opened from. */
  from: OpenedFrom;
  bottomInset: number;
};

/** "12 activities": of the whole result, not of the cards shown so far. */
export function useCountText(): (feed: ActivityFeed) => string {
  const { t } = useAppTranslation();
  return ({ data }) => {
    const count = data?.pages[0]?.total_count ?? data?.pages.flatMap(({ items }) => items).length ?? 0;
    return t(count === 1 ? "explore:results.totalOne" : "explore:results.totalMany", { count });
  };
}

export function BrowseList({ feed, categories, empty, header, from, bottomInset }: Props) {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const { columns, gap, cardWidth } = useCardGrid();
  const areas = useActivityAreaNames();
  const summary = useCountText();
  const items = feed.data?.pages.flatMap((page) => page.items) ?? [];
  // The last list, while a changed filter is on its way: dimmed, and without its own "Load more".
  const old = feed.isPlaceholderData;
  const opacity = old ? 0.5 : 1;
  // The circle is for a pull, not for a list that is read again by itself.
  const [pulled, setPulled] = useState(false);
  if (pulled && (old || !feed.isRefetching)) setPulled(false);

  let body: ReactNode = null;
  if (feed.isPending) body = <CardGridSkeleton />;
  else if (feed.isError && !feed.data)
    body = <ErrorState message={t("errors:home.listFailed")} retryLabel={t("common:retry")} busy={feed.isFetching} onRetry={() => void feed.refetch()} />;
  else if (items.length === 0) body = <View style={{ opacity }}>{empty}</View>;

  return (
    <FlatList
      key={columns}
      numColumns={columns}
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: space.lg, paddingTop: space.sm, paddingBottom: space.xl + bottomInset, gap }}
      columnWrapperStyle={{ gap }}
      keyboardShouldPersistTaps="handled"
      data={items}
      keyExtractor={(item) => item.id}
      refreshControl={
        <PullToRefresh
          refreshing={pulled}
          onRefresh={() => {
            setPulled(true);
            void feed.refetch();
          }}
        />
      }
      ListHeaderComponent={
        <View style={{ gap: space.md }}>
          {header}
          {feed.data && <AppText variant="label" accessibilityLiveRegion="polite" style={{ color: colors.textMuted, opacity }}>{summary(feed)}</AppText>}
          {body}
        </View>
      }
      renderItem={({ item }) => (
        <CardCell width={cardWidth} opacity={opacity}>
          <ActivityCard
            activity={item}
            category={categories.get(item.category_id)}
            picture={<ActivityPicture activity={item} icon={categories.get(item.category_id)?.icon} />}
            areaName={areas.get(item.venue.area_id)}
            onOpen={() => openActivitySheet(item, from)}
          />
        </CardCell>
      )}
      ListFooterComponent={
        <View style={{ gap: space.md }}>
          {feed.hasNextPage && !old && (
            <Button variant="outline" label={t("home:loadMore")} pending={feed.isFetchingNextPage} onPress={() => void feed.fetchNextPage()} />
          )}
          {feed.isFetchNextPageError && <Notice tone="error" message={t("errors:home.listFailed")} />}
        </View>
      }
    />
  );
}
