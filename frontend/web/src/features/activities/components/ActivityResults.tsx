import { useQueries } from "@tanstack/react-query";
import type { RefObject } from "react";
import {
  ActivityCard,
  ActivityCardSkeleton,
  CARD_GRID,
} from "../../../components/common/ActivityCard";
import { Waiting } from "../../../components/common/Waiting";
import { Button } from "../../../components/ui/button";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import { useSession } from "../../auth/api";
import {
  countQuery,
  useActivityAreaNames,
  type ActivityFeed,
  type BrowseQuery,
  type Category,
} from "../api";
import { viewerOf } from "../hooks/useViewerRole";

/** One filter that could be taken away, and the list without it. */
export interface Removal {
  name: string;
  query: BrowseQuery;
  remove: () => void;
}

/**
 * The cards of Explore, 20 per page with "Load more", and how many there are in all. While a
 * changed filter is on its way the old cards stay, dimmed (ui-spec 9.3).
 */
export function ActivityResults({
  feed,
  categories,
  region,
  removals,
  onClear,
  linkState,
  summaryRef,
}: {
  feed: ActivityFeed;
  categories: Map<string, Category>;
  /** The browse region's name, for an empty result. */
  region: string;
  removals: readonly Removal[];
  onClear: () => void;
  /** History state for each card's link (where the page was opened from). */
  linkState: unknown;
  summaryRef: RefObject<HTMLParagraphElement | null>;
}) {
  const { t } = useAppTranslation();
  const areas = useActivityAreaNames();
  const summary = useCountText();
  if (feed.isPending)
    return (
      <Waiting>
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
  const activities = feed.data.pages.flatMap((page) => page.items);
  const old = feed.isPlaceholderData;
  return (
    <div
      aria-busy={old}
      className={cn("flex flex-col gap-4 transition-opacity", old && "opacity-50")}
    >
      <p ref={summaryRef} role="status" tabIndex={-1} className="text-label text-text-muted">
        {summary(feed)}
      </p>
      {activities.length === 0 ? (
        <NoResults region={region} removals={removals} onClear={onClear} />
      ) : (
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
                tag={
                  role.kind === "host" ? "hosting" : role.kind === "member" ? "member" : undefined
                }
              />
            );
          })}
        </div>
      )}
      {feed.hasNextPage && !old && <LoadMore feed={feed} summaryRef={summaryRef} />}
      {feed.isFetchNextPageError && (
        <p role="alert" className="text-text-muted">
          {t("errors:home.listFailed")}
        </p>
      )}
    </div>
  );
}

/** "12 activities": of the whole result, not of the cards shown so far. */
export function useCountText(): (feed: ActivityFeed) => string {
  const { t } = useAppTranslation();
  return (feed) => {
    const pages = feed.data?.pages ?? [];
    const count = pages[0]?.total_count ?? pages.flatMap((page) => page.items).length;
    return t(count === 1 ? "explore:results.totalOne" : "explore:results.totalMany", { count });
  };
}

function LoadMore({
  feed,
  summaryRef,
}: {
  feed: ActivityFeed;
  summaryRef: RefObject<HTMLParagraphElement | null>;
}) {
  const { t } = useAppTranslation();
  return (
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
  );
}

/** At most this many filters are suggested. */
const SUGGESTIONS = 3;

/** Nothing matches: which filter to take away, with what is found then (ui-spec 11). */
function NoResults({
  region,
  removals,
  onClear,
}: {
  region: string;
  removals: readonly Removal[];
  onClear: () => void;
}) {
  const { t } = useAppTranslation();
  const account = useSession().data?.id;
  const counts = useQueries({ queries: removals.map(({ query }) => countQuery(account, query)) });
  const useful = removals
    .map((removal, index) => ({ ...removal, count: counts[index]?.data ?? 0 }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, SUGGESTIONS);
  const known = counts.every(({ isPending }) => !isPending);
  return (
    <div className="flex flex-col items-center gap-4 rounded-lg border border-border bg-surface-muted px-6 py-10 text-center text-text-muted">
      {removals.length === 0 || (removals.length === 1 && known && useful.length === 0) ? (
        <p>{t("explore:none.region", { region })}</p>
      ) : (
        <>
          <p>{t("explore:empty")}</p>
          {useful.length > 0 ? (
            <ul aria-label={t("explore:none.advice")} className="flex flex-col items-center gap-2">
              {useful.map(({ name, count, remove }) => (
                <li key={name}>
                  <Button
                    variant="outline"
                    className="h-auto min-h-11 py-2 whitespace-normal"
                    onClick={remove}
                  >
                    {t(count === 1 ? "explore:none.withoutOne" : "explore:none.withoutMany", {
                      name,
                      count,
                    })}
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            known && (
              <>
                <p>{t("explore:none.several")}</p>
                <Button variant="outline" onClick={onClear}>
                  {t("explore:chosen.clear")}
                </Button>
              </>
            )
          )}
        </>
      )}
    </div>
  );
}
