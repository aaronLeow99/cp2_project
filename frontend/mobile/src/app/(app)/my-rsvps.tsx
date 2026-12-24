// The user's RSVPs with their status, until the calendar and history arrive (A1.07). Each row opens
// the activity, where the place can be changed.
import { formatDateTime } from "@gatherx/i18n/time";
import { useInfiniteQuery } from "@tanstack/react-query";

import { useTheme } from "../../l0-foundations";
import { AppText, Button, Card, Skeleton } from "../../l1-controls";
import { EmptyState, ErrorState, Screen } from "../../l2-compositions";
import { openActivity } from "../../l4-features/discovery/open-activity";
import { listRsvps, type PersonalRsvp } from "../../l4-features/rsvp/api";
import { openedFrom } from "../../l4-features/rsvp/attribution";
import { errorKey } from "../../lib/errors";
import { useAppTranslation, useLocale } from "../../lib/i18n";

const STATUS_KEYS = {
  waitlisted: "activity:rsvp.status.waitlisted",
  offered: "activity:rsvp.status.offered",
  confirmed: "activity:rsvp.status.confirmed",
  cancelled: "activity:rsvp.status.cancelled",
  expired: "activity:rsvp.status.expired",
  withdrawn: "activity:rsvp.status.withdrawn",
} as const satisfies Record<PersonalRsvp["status"], string>;

export default function MyRsvps() {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { radius } = useTheme();
  const result = useInfiniteQuery({
    queryKey: ["rsvps", "mine"],
    queryFn: ({ pageParam, signal }) => listRsvps(pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  const items = result.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <Screen refreshing={result.isRefetching && !result.isFetchingNextPage} onRefresh={() => void result.refetch()}>
      {result.isPending && [0, 1, 2].map((key) => <Skeleton key={key} style={{ height: 104, borderRadius: radius.lg }} />)}
      {result.isError && (
        <ErrorState
          message={t(errorKey(result.error, "errors:rsvp.failed"))}
          retryLabel={t("common:retry")}
          busy={result.isFetching}
          onRetry={() => void result.refetch()}
        />
      )}
      {result.isSuccess && items.length === 0 && <EmptyState message={t("activity:rsvp.mineEmpty")} />}
      {items.map((item) => (
        <Card key={item.id} onPress={() => openActivity(item.activity_id, openedFrom("other"))}>
          <AppText variant="card">{item.activity_title}</AppText>
          <AppText variant="muted">{formatDateTime(item.activity_starts_at, locale)}</AppText>
          <AppText variant="label">{t(STATUS_KEYS[item.status])}</AppText>
        </Card>
      ))}
      {result.hasNextPage && (
        <Button variant="outline" label={t("common:loadMore")} pending={result.isFetchingNextPage} onPress={() => void result.fetchNextPage()} />
      )}
    </Screen>
  );
}
