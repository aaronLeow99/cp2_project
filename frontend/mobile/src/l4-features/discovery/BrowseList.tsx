// The cards of a browse list (Explore, Search), soonest first, 20 per page with "Load more", after
// the web's ActivityResults. The screen's own controls go in `header`.
import { router } from "expo-router";
import type { ReactNode } from "react";
import { FlatList, View } from "react-native";

import { useAppTranslation } from "../../lib/i18n";
import { useTheme } from "../../l0-foundations";
import { AppText, Button, Loading } from "../../l1-controls";
import { Notice } from "../../l2-compositions";
import { ActivityCard, type CardCategory } from "../../l3-components/ActivityCard";
import type { ActivityFilters } from "./explore-filters";
import { useActivityAreaNames, useActivityFeed } from "./mobile";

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
};

export function openActivity(id: string): void {
  router.push({ pathname: "/activities/[id]", params: { id } });
}

export function BrowseList({ filters, enabled, categories, canClear, onClear, empty, header }: Props) {
  const { t } = useAppTranslation();
  const { colors, radius, space } = useTheme();
  const areas = useActivityAreaNames();
  const feed = useActivityFeed(filters, PAGE, enabled);
  // A disabled feed (Search before a valid term) shows nothing, even if the same filters are cached.
  const items = enabled ? (feed.data?.pages.flatMap((page) => page.items) ?? []) : [];
  const count = items.length;
  const summary = t(`explore:results.${feed.hasNextPage ? "showing" : "total"}${count === 1 ? "One" : "Many"}`, { count });

  let body: ReactNode = null;
  if (feed.isPending && enabled) body = <Loading label={t("explore:loading")} />;
  else if (enabled && feed.isError && !feed.data) {
    body = (
      <View style={{ gap: space.sm, alignItems: "flex-start" }}>
        <Notice tone="error" message={t("errors:home.listFailed")} />
        <Button label={t("common:retry")} onPress={() => void feed.refetch()} />
      </View>
    );
  } else if (enabled && feed.isSuccess && count === 0) {
    body = (
      <View
        style={{
          gap: space.md,
          alignItems: "center",
          padding: space.xl,
          borderRadius: radius.lg,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surfaceMuted,
        }}
      >
        <AppText variant="muted" style={{ textAlign: "center" }}>{empty ?? t("explore:empty")}</AppText>
        {canClear && <Button label={t("explore:clear")} onPress={onClear} />}
      </View>
    );
  }

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: space.xl, gap: space.xl }}
      keyboardShouldPersistTaps="handled"
      data={items}
      keyExtractor={(item) => item.id}
      refreshing={feed.isRefetching && !feed.isFetchingNextPage}
      onRefresh={() => void feed.refetch()}
      ListHeaderComponent={
        <View style={{ gap: space.md }}>
          {header}
          {count > 0 && <AppText variant="label" accessibilityRole="summary" style={{ color: colors.textMuted }}>{summary}</AppText>}
          {body}
        </View>
      }
      renderItem={({ item }) => (
        <ActivityCard
          activity={item}
          category={categories.get(item.category_id)}
          areaName={areas.get(item.venue.area_id)}
          onOpen={() => openActivity(item.id)}
        />
      )}
      ListFooterComponent={
        <View style={{ gap: space.md }}>
          {enabled && feed.hasNextPage && (
            <Button
              label={t(feed.isFetchingNextPage ? "common:loadingMore" : "home:loadMore")}
              disabled={feed.isFetching}
              onPress={() => void feed.fetchNextPage()}
            />
          )}
          {feed.isFetchNextPageError && <Notice tone="error" message={t("errors:home.listFailed")} />}
        </View>
      }
    />
  );
}
