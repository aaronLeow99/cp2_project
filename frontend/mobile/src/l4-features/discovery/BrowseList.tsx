// The cards of a browse list (Explore), soonest first, 20 per page with "Load more", after the web's
// ActivityResults. The screen's own controls go in `header`.
import type { ReactNode } from "react";
import { FlatList, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button } from "../../l1-controls";
import { EmptyState, ErrorState, Notice, PullToRefresh } from "../../l2-compositions";
import { ActivityCard, type CardCategory } from "../../l3-components/ActivityCard";
import { useAppTranslation } from "../../lib/i18n";
import type { OpenedFrom } from "../rsvp/attribution";
import { CardCell, CardGridSkeleton, useCardGrid } from "./CardGrid";
import type { ActivityFilters } from "./explore-filters";
import { useActivityAreaNames, useActivityFeed } from "./mobile";
import { openActivity } from "./open-activity";

const PAGE = 20;

type Props = {
  filters: ActivityFilters;
  enabled: boolean;
  categories: ReadonlyMap<string, CardCategory>;
  canClear: boolean;
  onClear: () => void;
  /** The empty-state text; Explore's by default. */
  empty?: string;
  header: ReactNode;
  /** Where a card says it was opened from. */
  from: OpenedFrom;
  bottomInset: number;
};

export function BrowseList({ filters, enabled, categories, canClear, onClear, empty, header, from, bottomInset }: Props) {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const { columns, gap, cardWidth } = useCardGrid();
  const areas = useActivityAreaNames();
  const feed = useActivityFeed(filters, PAGE, enabled);
  // A disabled feed (a search that is too short) shows nothing, even if the same filters are cached.
  const items = enabled ? (feed.data?.pages.flatMap((page) => page.items) ?? []) : [];
  const count = items.length;
  const summary = t(`explore:results.${feed.hasNextPage ? "showing" : "total"}${count === 1 ? "One" : "Many"}`, { count });

  let body: ReactNode = null;
  if (feed.isPending && enabled) body = <CardGridSkeleton />;
  else if (enabled && feed.isError && !feed.data)
    body = <ErrorState message={t("errors:home.listFailed")} retryLabel={t("common:retry")} busy={feed.isFetching} onRetry={() => void feed.refetch()} />;
  else if (enabled && feed.isSuccess && count === 0)
    body = (
      <EmptyState message={empty ?? t("explore:empty")}>
        {canClear && <Button variant="outline" label={t("explore:clear")} onPress={onClear} />}
      </EmptyState>
    );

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
      refreshControl={<PullToRefresh refreshing={feed.isRefetching && !feed.isFetchingNextPage} onRefresh={() => void feed.refetch()} />}
      ListHeaderComponent={
        <View style={{ gap: space.md }}>
          {header}
          {count > 0 && <AppText variant="label" accessibilityLiveRegion="polite" style={{ color: colors.textMuted }}>{summary}</AppText>}
          {body}
        </View>
      }
      renderItem={({ item }) => (
        <CardCell width={cardWidth}>
          <ActivityCard
            activity={item}
            category={categories.get(item.category_id)}
            areaName={areas.get(item.venue.area_id)}
            onOpen={() => openActivity(item.id, from)}
          />
        </CardCell>
      )}
      ListFooterComponent={
        <View style={{ gap: space.md }}>
          {enabled && feed.hasNextPage && (
            <Button variant="outline" label={t("home:loadMore")} pending={feed.isFetchingNextPage} onPress={() => void feed.fetchNextPage()} />
          )}
          {feed.isFetchNextPageError && <Notice tone="error" message={t("errors:home.listFailed")} />}
        </View>
      }
    />
  );
}
