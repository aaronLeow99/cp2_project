import { ActivityCard, ActivityCardSkeleton } from "../../../components/common/ActivityCard";
import { Button } from "../../../components/ui/button";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import { useActivityAreaNames, useActivityFeed, type ActivityFilters, type Category } from "../api";
import { viewerOf } from "../hooks/useViewerRole";

/** Cards of a browse list (Explore, Search), soonest first, 20 per page with "Load more". */

const PAGE = 20;
// Same grid as For You.
export const GRID =
  "grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(170px,1fr))]";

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
  const areas = useActivityAreaNames();
  const feed = useActivityFeed(filters, PAGE, enabled);
  if (feed.isPending)
    return (
      <div className={GRID}>
        {Array.from({ length: 8 }, (_, index) => (
          <ActivityCardSkeleton key={index} />
        ))}
      </div>
    );
  if (feed.isError)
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
  const activities = feed.data.pages.flatMap((page) => page.items);
  if (activities.length === 0)
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-surface-muted px-6 py-10 text-center text-text-muted">
        <p>{empty ?? t("explore:empty")}</p>
        {canClear && (
          <Button variant="outline" size="sm" onClick={onClear}>
            {t("explore:clear")}
          </Button>
        )}
      </div>
    );
  return (
    <div className="flex flex-col items-center gap-8">
      <div className={cn(GRID, "w-full")}>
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
          aria-busy={feed.isFetchingNextPage}
          disabled={feed.isFetchingNextPage}
          onClick={() => void feed.fetchNextPage()}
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
