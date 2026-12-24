import { matchLocale } from "@gatherx/i18n/metadata";
import { MapPin } from "lucide-react";
import { Component, useId, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ActivityCard, ActivityCardSkeleton } from "../components/common/ActivityCard";
import { StarField } from "../components/common/StarField";
import { SkeletonRows, Waiting } from "../components/common/Waiting";
import { Button } from "../components/ui/button";
import { CategoryEditorButton } from "../features/activities/components/CategoryEditorButton";
import { SearchField } from "../features/activities/components/SearchField";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import {
  isCategoryCode,
  useActivities,
  useActivityAreaNames,
  useActivityFeed,
  useCategories,
  useCategoryPrefs,
  type Activity,
  type ActivityFilters,
  type Category,
} from "../features/activities/api";
import { useSession } from "../features/auth/api";
import { useRegions } from "../features/onboarding/api";
import { useRecommendations } from "../features/recommend/api";
import { useImpressions } from "../features/recommend/hooks/useImpressions";
import { useUpcomingRsvps, type MyRsvp } from "../features/rsvp/api";
import { openedFrom } from "../features/rsvp/attribution";
import { cn } from "../lib/cn";
import { useAppTranslation } from "../lib/i18n";
import type { Sky } from "../lib/star-field";
import { formatBadge, formatTime, weekendRange } from "../lib/time";

/**
 * / (signed in): For You, following the layout sample's For You screen (T-W2.03). The For You
 * tab shows "Picked for you" (GET /recommendations) and one section per pinned category; the
 * other tabs list the home area's activities; each category section links to Explore ("See all").
 * The search field opens /search (T-W2.05). The home area is shown, not changed here: it links to
 * Settings (T-W1.07).
 */

const TABS = ["forYou", "nearby", "thisWeekend", "free"] as const;
type Tab = (typeof TABS)[number];
type FeedTab = Exclude<Tab, "forYou">;

// Fills two rows of three or three rows of two.
const SECTION_SIZE = 6;
const FEED_PAGE = 20;
const NEXT_GAMES = 3;

/** The sky over the search field and the tabs, ending above the first heading (ui-spec 3.10). */
const SKY: Sky = {
  seed: "home",
  slope: -0.1,
  middle: 0.5,
  half: 0.34,
  spikes: [
    [0.66, 0.66],
    [0.5, 0.12],
  ],
};

// relative: keeps each tab's text inside the scrolling tab list.
const TAB =
  "relative h-10 shrink-0 rounded-full px-4 text-label whitespace-nowrap data-[state=active]:bg-glass-fill-selected data-[state=active]:font-semibold data-[state=active]:shadow-none";
// Home: two columns, three from 1280 px, where the right rail is beside them (ui-spec 3.9).
const GRID = "grid grid-cols-2 gap-3 sm:gap-5 xl:grid-cols-3";

function isTab(value: string | null): value is Tab {
  return TABS.some((tab) => tab === value);
}

/** The home area as "Area" and "State · Area", or null until the profile and regions load. */
function useHomeArea(): {
  id: string | undefined;
  label: { short: string; full: string } | null;
} {
  const session = useSession();
  const regions = useRegions();
  const id = session.data?.home_area_id ?? undefined;
  const area = regions.data?.find((region) => region.id === id);
  const state = regions.data?.find((region) => region.id === area?.parent_id);
  const label = area
    ? { short: area.name, full: state ? `${state.name} · ${area.name}` : area.name }
    : null;
  return { id, label };
}

function useCategoryLookup() {
  const { t } = useAppTranslation();
  const categories = useCategories();
  const byId = new Map((categories.data ?? []).map((category) => [category.id, category]));
  const name = (category: Category | undefined) =>
    category
      ? isCategoryCode(category.code)
        ? t(`categories:${category.code}`)
        : category.name
      : "";
  return { byId, name };
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id={id} className="text-h2">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function CardSkeletons({ count, onRetry }: { count: number; onRetry: () => void }) {
  return (
    <Waiting onRetry={onRetry}>
      <div className={GRID}>
        {Array.from({ length: count }, (_, index) => (
          <ActivityCardSkeleton key={index} />
        ))}
      </div>
    </Waiting>
  );
}

function Failed({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useAppTranslation();
  return (
    <div className="flex flex-col items-start gap-3">
      <p role="alert" className="text-text-muted">
        {message}
      </p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        {t("common:retry")}
      </Button>
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-surface-muted px-6 py-10 text-center text-text-muted">
      {children}
    </div>
  );
}

function CardGrid({ activities }: { activities: Activity[] }) {
  const { byId } = useCategoryLookup();
  const areas = useActivityAreaNames();
  return (
    <div className={cn("cards-enter", GRID)}>
      {activities.map((activity) => (
        <ActivityCard
          key={activity.id}
          activity={activity}
          category={byId.get(activity.category_id)}
          areaName={areas.get(activity.venue.area_id)}
          state={openedFrom("for_you")}
        />
      ))}
    </div>
  );
}

type PickedErrorBoundaryProps = {
  children: ReactNode;
  fallback: ReactNode;
  data: ReturnType<typeof useRecommendations>["data"];
};

class PickedErrorBoundary extends Component<PickedErrorBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(previous: PickedErrorBoundaryProps) {
    // The refetch promise can resolve before React receives the new query data.
    if (this.state.failed && previous.data !== this.props.data) {
      this.setState({ failed: false });
    }
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function PickedSection({ area, onSeeNearby }: { area: string; onSeeNearby: () => void }) {
  const { t } = useAppTranslation();
  const picks = useRecommendations();
  return (
    <Section title={t("home:sections.picked")}>
      <PickedErrorBoundary
        data={picks.data}
        fallback={
          <Failed
            message={t("errors:home.recommendationsFailed")}
            onRetry={() => void picks.refetch()}
          />
        }
      >
        <PickedCards area={area} onSeeNearby={onSeeNearby} picks={picks} />
      </PickedErrorBoundary>
    </Section>
  );
}

function PickedCards({
  area,
  onSeeNearby,
  picks,
}: {
  area: string;
  onSeeNearby: () => void;
  picks: ReturnType<typeof useRecommendations>;
}) {
  const { t } = useAppTranslation();
  const impressions = useImpressions();
  const { byId } = useCategoryLookup();
  const areas = useActivityAreaNames();
  let body: ReactNode;
  if (picks.isPending)
    body = <CardSkeletons count={SECTION_SIZE} onRetry={() => void picks.refetch()} />;
  else if (picks.isError)
    body = (
      <Failed
        message={t("errors:home.recommendationsFailed")}
        onRetry={() => void picks.refetch()}
      />
    );
  else if (picks.data.items.length === 0)
    body = (
      <Empty>
        <p>{t("home:pickedEmpty", { area })}</p>
        <Button variant="outline" size="sm" onClick={onSeeNearby}>
          {t("home:seeNearby")}
        </Button>
      </Empty>
    );
  else
    body = (
      <div className={cn("cards-enter", GRID)}>
        {picks.data.items.map(({ activity, impression_id: impressionId }) => (
          <div key={activity.id} ref={impressionId ? impressions.track(impressionId) : undefined}>
            <ActivityCard
              activity={activity}
              category={byId.get(activity.category_id)}
              areaName={areas.get(activity.venue.area_id)}
              onOpen={impressionId ? () => impressions.click(impressionId) : undefined}
              state={openedFrom("for_you", impressionId)}
            />
          </div>
        ))}
      </div>
    );
  return body;
}

function CategorySection({ category, areaId }: { category: Category; areaId: string | undefined }) {
  const { t } = useAppTranslation();
  const { name } = useCategoryLookup();
  const list = useActivities({ category_id: category.id, area_id: areaId }, SECTION_SIZE);
  let body: ReactNode;
  if (list.isPending)
    body = <CardSkeletons count={SECTION_SIZE} onRetry={() => void list.refetch()} />;
  else if (list.isError)
    body = <Failed message={t("errors:home.listFailed")} onRetry={() => void list.refetch()} />;
  else if (list.data.items.length === 0)
    body = (
      <Empty>
        <p>{t("home:sectionEmpty")}</p>
      </Empty>
    );
  else body = <CardGrid activities={list.data.items} />;
  const title = name(category);
  return (
    <Section
      title={title}
      action={
        <Link
          to={`/explore?cat=${encodeURIComponent(category.code)}`}
          aria-label={t("home:seeAllIn", { category: title })}
          className="inline-flex min-h-11 shrink-0 items-center rounded-full px-2 text-label font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {t("home:seeAll")}
        </Link>
      }
    >
      {body}
    </Section>
  );
}

function PinnedSections({ areaId }: { areaId: string | undefined }) {
  const { t } = useAppTranslation();
  const prefs = useCategoryPrefs();
  const { byId } = useCategoryLookup();
  if (prefs.isPending)
    return <CardSkeletons count={SECTION_SIZE} onRetry={() => void prefs.refetch()} />;
  if (prefs.isError)
    return <Failed message={t("errors:home.listFailed")} onRetry={() => void prefs.refetch()} />;
  return prefs.data.category_ids.flatMap((id) => {
    const category = byId.get(id);
    return category ? [<CategorySection key={id} category={category} areaId={areaId} />] : [];
  });
}

function Feed({ tab, areaId, area }: { tab: FeedTab; areaId: string | undefined; area: string }) {
  const { t } = useAppTranslation();
  // Fixed per mount so the query key stays stable while the tab is open.
  const [weekend] = useState(() => weekendRange(new Date()));
  const filters: ActivityFilters = { area_id: areaId };
  if (tab === "thisWeekend") {
    filters.from_at = weekend.from;
    filters.until_at = weekend.until;
  }
  if (tab === "free") filters.price = "free";
  const feed = useActivityFeed(filters, FEED_PAGE);
  if (feed.isPending) return <CardSkeletons count={8} onRetry={() => void feed.refetch()} />;
  if (feed.isError)
    return <Failed message={t("errors:home.listFailed")} onRetry={() => void feed.refetch()} />;
  const activities = feed.data.pages.flatMap((page) => page.items);
  if (activities.length === 0)
    return (
      <Empty>
        <p>{t(`home:feedEmpty.${tab}`, { area })}</p>
      </Empty>
    );
  return (
    <div className="flex flex-col items-center gap-8">
      <div className="w-full">
        <CardGrid activities={activities} />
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

const STATUS_KEYS = {
  confirmed: "home:nextStatus.confirmed",
  offered: "home:nextStatus.offered",
  waitlisted: "home:nextStatus.waitlisted",
} as const;

function NextGame({ rsvp }: { rsvp: MyRsvp }) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const badge = formatBadge(rsvp.activity_starts_at, locale);
  const status = Object.hasOwn(STATUS_KEYS, rsvp.status)
    ? t(STATUS_KEYS[rsvp.status as keyof typeof STATUS_KEYS])
    : null;
  return (
    <li>
      <Link
        to={`/a/${rsvp.activity_id}`}
        className="flex items-center gap-3 rounded-md p-1 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <div className="flex size-12 shrink-0 flex-col items-center justify-center rounded-sm bg-surface-muted">
          <div className="text-small font-semibold text-text-muted uppercase">{badge.month}</div>
          <div className="text-h3 text-text">{badge.day}</div>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="truncate text-label font-semibold text-text">{rsvp.activity_title}</div>
          <div className="text-meta text-text-muted tabular-nums">
            {formatTime(rsvp.activity_starts_at, locale)}
            {status && ` · ${status}`}
          </div>
        </div>
      </Link>
    </li>
  );
}

function NextGames() {
  const { t } = useAppTranslation();
  const next = useUpcomingRsvps(NEXT_GAMES);
  let body: ReactNode;
  if (next.isPending)
    body = (
      <Waiting onRetry={() => void next.refetch()}>
        <SkeletonRows count={2} className="h-12" />
      </Waiting>
    );
  else if (next.isError)
    body = <Failed message={t("errors:home.nextFailed")} onRetry={() => void next.refetch()} />;
  else if (next.data.length === 0)
    body = <p className="text-body text-text-muted">{t("home:next.empty")}</p>;
  else
    body = (
      <ul className="flex flex-col gap-2">
        {next.data.map((rsvp) => (
          <NextGame key={rsvp.id} rsvp={rsvp} />
        ))}
      </ul>
    );
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5">
      <h2 className="text-h2">{t("home:next.title")}</h2>
      {body}
    </section>
  );
}

export function ForYouRoute() {
  const { t } = useAppTranslation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab");
  const tab: Tab = isTab(requested) ? requested : "forYou";
  const home = useHomeArea();
  const country = t("home:region");
  const area = home.label ?? { short: country, full: country };

  const selectTab = (value: string) => {
    if (!isTab(value)) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === "forYou") next.delete("tab");
        else next.set("tab", value);
        return next;
      },
      { replace: true },
    );
  };

  return (
    <div className="relative isolate flex flex-col gap-5">
      <StarField sky={SKY} negative className="star-fade -inset-x-6 -top-6 h-42" />
      <h1 className="sr-only">{t("nav:forYou")}</h1>
      <div className="flex items-center gap-2 md:gap-3">
        {/* Enter opens /search with the term (T-W2.05). */}
        <SearchField
          className="min-w-0 flex-1 max-md:[&_input]:pr-2 max-md:[&_input]:pl-10 max-md:[&_svg]:left-3"
          onSearch={(term) =>
            void navigate(term ? `/search?${new URLSearchParams({ q: term })}` : "/search")
          }
        />
        {/* Not changed here: a link to Settings; on phone only the area name (owner, T-W1.07). */}
        <Link
          to="/settings/account"
          aria-label={t("home:areaLink", { label: t("home:regionLabel"), area: area.full })}
          className="flex h-12 min-w-0 shrink-0 items-center gap-1.5 rounded-full border border-input bg-surface px-3 text-label font-semibold text-text hover:border-text hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-md:max-w-[44%] md:h-11 md:gap-2 md:px-5"
        >
          <MapPin aria-hidden="true" className="size-4 shrink-0" />
          <span className="truncate md:hidden">{area.short}</span>
          <span className="hidden truncate md:inline">{area.full}</span>
        </Link>
      </div>

      <div className="flex flex-col gap-8 xl:grid xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
        <Tabs value={tab} onValueChange={selectTab}>
          {/* Its own glass, so the tab names never lie on bare stars. */}
          <div className="glass w-fit max-w-full rounded-full">
            <TabsList
              aria-label={t("home:tabs.label")}
              className="flex gap-1 overflow-x-auto rounded-full bg-transparent p-1"
            >
              <TabsTrigger value="forYou" className={TAB}>
                {t("nav:forYou")}
              </TabsTrigger>
              {(["nearby", "thisWeekend", "free"] as const).map((key) => (
                <TabsTrigger key={key} value={key} className={TAB}>
                  {t(`home:tabs.${key}`)}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          <TabsContent value="forYou" className="mt-8 flex flex-col gap-10">
            <PickedSection area={area.full} onSeeNearby={() => selectTab("nearby")} />
            <div className="flex items-center justify-between border-b border-border">
              <h2 className="text-body font-semibold">{t("explore:pins.title")}</h2>
              <CategoryEditorButton />
            </div>
            <PinnedSections areaId={home.id} />
          </TabsContent>
          {(["nearby", "thisWeekend", "free"] as const).map((key) => (
            <TabsContent key={key} value={key} className="mt-8">
              <Feed tab={key} areaId={home.id} area={area.full} />
            </TabsContent>
          ))}
        </Tabs>

        {/* Right rail (web_architecture section 8): from 1280 px only. */}
        <aside className="hidden flex-col gap-4 xl:flex">
          <NextGames />
          <section className="flex flex-col items-start gap-3 rounded-lg border border-border bg-surface p-5">
            <h2 className="text-h2">{t("home:short.title")}</h2>
            <Button asChild size="sm">
              <Link to="/create">{t("home:short.action")}</Link>
            </Button>
          </section>
        </aside>
      </div>
    </div>
  );
}
