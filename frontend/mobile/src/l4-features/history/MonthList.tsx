import type { UseInfiniteQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button, PressableScale, Skeleton } from "../../l1-controls";
import { EmptyState, ErrorState, Notice } from "../../l2-compositions";
import { calendarDayFormatter } from "../../lib/calendar-day";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import { ListPanel } from "../manage/ListPanel";
import { byMonth } from "./months";

/** Rows under the name of their month, then the state of the list that feeds them. */
export function MonthList<T extends { starts_at: string }>({
  query,
  rows,
  row,
  empty,
}: {
  query: Pick<UseInfiniteQueryResult, "isPending" | "isError" | "data" | "isFetching" | "hasNextPage" | "isFetchingNextPage" | "isFetchNextPageError" | "refetch" | "fetchNextPage">;
  rows: readonly T[];
  row: (item: T) => ReactNode;
  empty: string;
}) {
  const { t } = useAppTranslation();
  const { radius, space } = useTheme();
  const name = calendarDayFormatter(useLocale(), { month: "long", year: "numeric" });
  if (query.isPending) return <Skeleton style={{ height: 200, borderRadius: radius.lg }} />;
  if (query.isError && !query.data)
    return <ErrorState message={t("history:loadFailed")} retryLabel={t("common:retry")} busy={query.isFetching} onRetry={() => void query.refetch()} />;
  return (
    <View style={{ gap: space.lg }}>
      {byMonth(rows).map(({ month, rows: grouped }) => (
        <View key={month} style={{ gap: space.sm }}>
          <AppText variant="label" accessibilityRole="header">{name(`${month}-01`)}</AppText>
          <ListPanel>{grouped.map(row)}</ListPanel>
        </View>
      ))}
      {rows.length === 0 && !query.hasNextPage && <EmptyState message={empty} />}
      {query.hasNextPage && <Button variant="outline" label={t("profile:more")} pending={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} />}
      {query.isFetchNextPageError && <Notice tone="error" message={t("history:loadFailed")} />}
    </View>
  );
}

/** One activity: its name and facts open it; a second action may stand below. */
export function MonthRow({ title, facts, onOpen, action }: { title: string; facts: string; onOpen: () => void; action?: ReactNode }) {
  const { radius, space } = useTheme();
  return (
    <View style={{ padding: space.sm, gap: space.sm, alignItems: "flex-start" }}>
      <PressableScale radius={radius.md} accessibilityRole="link" onPress={onOpen} containerStyle={{ alignSelf: "stretch" }} style={{ minHeight: 48, justifyContent: "center", padding: space.sm }}>
        <AppText variant="card">{title}</AppText>
        <AppText variant="muted">{facts}</AppText>
      </PressableScale>
      {action && <View style={{ paddingLeft: space.sm, paddingBottom: space.xs, gap: space.sm }}>{action}</View>}
    </View>
  );
}
