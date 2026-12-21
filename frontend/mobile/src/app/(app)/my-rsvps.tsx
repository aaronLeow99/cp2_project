// My RSVPs (A1.01 moves it onto the kit and i18n; A1.03 rebuilds it).
import { useInfiniteQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { formatDateTime } from "@gatherx/i18n/time";

import { listRsvps } from "../../l4-features/rsvp/api";
import { RsvpControls } from "../../l4-features/rsvp/Controls";
import { errorKey } from "../../lib/errors";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import { AppText, Button, Card, Loading } from "../../l1-controls";
import { Notice, Screen } from "../../l2-compositions";

export default function MyRsvps() {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const result = useInfiniteQuery({
    queryKey: ["my-rsvps"],
    queryFn: ({ pageParam, signal }) => listRsvps(pageParam, undefined, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    refetchInterval: 15_000,
  });
  const items = result.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <Screen refreshing={result.isRefetching} onRefresh={() => void result.refetch()}>
      {result.isPending && <Loading label={t("activity:rsvp.mineLoading")} />}
      {result.isError && (
        <>
          <Notice tone="error" message={t(errorKey(result.error, "errors:rsvp.failed"))} />
          <Button label={t("common:retry")} onPress={() => void result.refetch()} />
        </>
      )}
      {result.isSuccess && items.length === 0 && <AppText variant="muted">{t("activity:rsvp.mineEmpty")}</AppText>}
      {items.map((item) => (
        <Card key={item.id}>
          <Button
            variant="link"
            accessibilityRole="link"
            label={item.activity_title}
            onPress={() => router.push({ pathname: "/activities/[id]", params: { id: item.activity_id } })}
          />
          <AppText variant="muted">{formatDateTime(item.activity_starts_at, locale)}</AppText>
          <RsvpControls rsvp={item} />
        </Card>
      ))}
      {result.hasNextPage && (
        <Button
          label={t(result.isFetchingNextPage ? "common:loadingMore" : "common:loadMore")}
          disabled={result.isFetching}
          onPress={() => void result.fetchNextPage()}
        />
      )}
    </Screen>
  );
}
