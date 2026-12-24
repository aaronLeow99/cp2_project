import { useRef } from "react";
import {
  ActivityCard,
  ActivityCardSkeleton,
  CARD_GRID,
} from "../../../components/common/ActivityCard";
import { Waiting } from "../../../components/common/Waiting";
import { Button } from "../../../components/ui/button";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import { useActivityAreaNames, useActivityFeed, type ActivityFilters, type Category } from "../api";
import { viewerOf } from "../hooks/useViewerRole";

/** Cards of a browse list (Explore, Search), soonest first, 20 per page with "Load more". */

const PAGE = 20;

export function ActivityResults({
  filters,
  enabled,
  categories,
  canClear,
  onClear,
  empty,
  linkState,
}: {
  filters: ActivityFilters;
  enabled: boolean;
  categories: Map<string, Category>;
  canClear: boolean;
  onClear: () => void;
  /** The empty-state text; Explore's by default. */
  empty?: string;
  /** History state for each card's link (where the page was opened from). */
  linkState?: unknown;
}) {
  const { t } = useAppTranslation();
  const summaryRef = useRef<HTMLParagraphElement>(null);
  const areas = useActivityAreaNames();
  const feed = useActivityFeed(filters, PAGE, enabled);
  if (feed.isPending)
    return (
      <Waiting onRetry={() => void feed.refetch()}>
        <div className={CARD_GRID}>
          {Array.from({ length: 8 }, (_, index) => (
            <ActivityCardSkeleton key={index} />
          ))}
        </div>
      </Waiting>
    );
  if (feed.isError && !feed.data)
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="alert" className="text-text-muted">
          {t("errors:home.listFailed")}
        </p>
        <Button variant="outline" size="sm" onClick={() => void feed.refetch()}>
          {t("common:retry")}
        </Button>
      </div>
    );
  const activities = feed.data?.pages.flatMap((page) => page.items) ?? [];
  if (activities.length === 0)
    return (
      <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-surface-muted px-6 py-10 text-center text-text-muted">
        <p>{empty ?? t("explore:empty")}</p>
        {canClear && (
          <Button variant="outline" size="sm" onClick={onClear}>
            {t("explore:clear")}
          </Button>
        )}
      </div>
    );
  const count = activities.length;
  const scope = feed.hasNextPage ? "showing" : "total";
  const quantity = count === 1 ? "One" : "Many";
  const summary = t(`explore:results.${scope}${quantity}`, { count });
  return (
    <div className="flex flex-col gap-4">
      <p ref={summaryRef} role="status" tabIndex={-1} className="text-label text-text-muted">
        {summary}
      </p>
      <div className={cn("cards-enter", CARD_GRID)}>
        {activities.map((activity) => {
          const role = viewerOf(activity).role;
          return (
            <ActivityCard
              key={activity.id}
              activity={activity}
              category={categories.get(activity.category_id)}
              areaName={areas.get(activity.venue.area_id)}
              state={linkState}
              tag={role.kind === "host" ? "hosting" : role.kind === "member" ? "member" : undefined}
            />
          );
        })}
      </div>
      {feed.hasNextPage && (
        <Button
          variant="outline"
          className="self-center"
          aria-busy={feed.isFetchingNextPage}
          aria-disabled={feed.isFetchingNextPage}
          onClick={(event) => {
            if (feed.isFetchingNextPage) return;
            const button = event.currentTarget;
            const hadFocus = document.activeElement === button;
            void feed.fetchNextPage().then((result) => {
              if (
                !result.hasNextPage &&
                hadFocus &&
                (document.activeElement === button || document.activeElement === document.body)
              ) {
                summaryRef.current?.focus({ preventScroll: true });
              }
            });
          }}
        >
          {t("home:loadMore")}
        </Button>
      )}
      {feed.isFetchNextPageError && (
        <p role="alert" className="text-text-muted">
          {t("errors:home.listFailed")}
        </p>
      )}
    </div>
  );
}
