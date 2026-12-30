import { matchLocale } from "@gatherx/i18n/metadata";
import { Search } from "lucide-react";
import { Component, useEffect, useId, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { ActivityCard, ActivityCardSkeleton } from "../components/common/ActivityCard";
import { openPanel } from "../components/common/panel-link";
import { SEARCH_STATE } from "../components/common/search-link";
import { StarField } from "../components/common/StarField";
import { SkeletonRows, Waiting } from "../components/common/Waiting";
import { Button } from "../components/ui/button";
import {
  isCategoryCode,
  useActivityAreaNames,
  useCategories,
  useHomeSections,
  type Activity,
  type Category,
} from "../features/activities/api";
import { useBrowseRegion } from "../features/activities/hooks/useBrowseRegion";
import { useRecommendations } from "../features/recommend/api";
import { useImpressions } from "../features/recommend/hooks/useImpressions";
import { useUpcomingRsvps, type MyRsvp } from "../features/rsvp/api";
import { openedFrom } from "../features/rsvp/attribution";
import { cn } from "../lib/cn";
import { useAppTranslation } from "../lib/i18n";
import type { Sky } from "../lib/star-field";
import { formatBadge, formatTime } from "../lib/time";

/**
 * / (signed in): Home (ui-spec 11, D-39). The search field opens Explore. For You is the ranked
 * list, from the user's interests in their browse region (GET /recommendations); below it one
 * section per category, soonest first, each with "See all" (Explore with that category). A category
 * with no activity is not shown. The next activities and the create prompt are beside the list from
 * 1024 px and above it from 768 px.
 */

// Fills two rows of three or three rows of two.
const SECTION_SIZE = 6;
const NEXT_GAMES = 3;

/** The sky over the search field, ending above the first heading (ui-spec 3.10). */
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

// Home: two columns, three from 1280 px, where the right rail is beside them (ui-spec 3.9).
const GRID = "grid grid-cols-2 gap-3 sm:gap-5 xl:grid-cols-3";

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

function CardSkeletons({ count }: { count: number }) {
  return (
    <Waiting>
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

function ForYou({ region }: { region: string }) {
  const { t } = useAppTranslation();
  const picks = useRecommendations();
  return (
    <Section title={t("nav:forYou")}>
      <PickedErrorBoundary
        data={picks.data}
        fallback={
          <Failed
            message={t("errors:home.recommendationsFailed")}
            onRetry={() => void picks.refetch()}
          />
        }
      >
        <PickedCards region={region} picks={picks} />
      </PickedErrorBoundary>
    </Section>
  );
}

function PickedCards({
  region,
  picks,
}: {
  region: string;
  picks: ReturnType<typeof useRecommendations>;
}) {
  const { t } = useAppTranslation();
  const impressions = useImpressions(openPanel(useLocation()) !== null);
  const { byId } = useCategoryLookup();
  const areas = useActivityAreaNames();
  let body: ReactNode;
  if (picks.isPending) body = <CardSkeletons count={SECTION_SIZE} />;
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
        <p>{t("home:forYouEmpty", { region })}</p>
        <Button asChild variant="outline" size="sm">
          <Link to="/explore">{t("home:exploreAll")}</Link>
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

/** One section per category that has an upcoming activity, in the order of the catalogue. */
function CategorySections() {
  const { t } = useAppTranslation();
  const home = useHomeSections(SECTION_SIZE);
  const { byId, name } = useCategoryLookup();
  if (home.isPending) return <CardSkeletons count={SECTION_SIZE} />;
  if (home.isError)
    return <Failed message={t("errors:home.listFailed")} onRetry={() => void home.refetch()} />;
  return home.data.sections.flatMap(({ category_id: id, items }) => {
    const category = byId.get(id);
    if (!category || items.length === 0) return [];
    const title = name(category);
    return [
      <Section
        key={id}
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
        <CardGrid activities={items} />
      </Section>,
    ];
  });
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
      <Waiting>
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

/** Looks like the search field and opens it, in Explore. Ctrl/Cmd+K does the same. */
function SearchLink() {
  const { t } = useAppTranslation();
  const navigate = useNavigate();
  useEffect(() => {
    const open = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      void navigate("/explore", { state: SEARCH_STATE });
    };
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, [navigate]);
  return (
    <Link
      to="/explore"
      state={SEARCH_STATE}
      className="flex h-12 items-center gap-3 rounded-full border border-input bg-surface px-4 text-body text-text-muted transition-colors hover:border-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:h-11"
    >
      <Search aria-hidden="true" className="size-5 shrink-0" />
      <span className="truncate">{t("home:search.placeholder")}</span>
    </Link>
  );
}

export function ForYouRoute() {
  const { t } = useAppTranslation();
  const region = useBrowseRegion() ?? t("home:region");
  return (
    <div className="relative isolate flex flex-col gap-8">
      <StarField sky={SKY} negative className="star-fade -inset-x-6 -top-6 h-37 md:h-40" />
      <h1 className="sr-only">{t("nav:home")}</h1>
      {/* Room for the sky, which ends above the first heading. */}
      <div className="py-6 md:py-8">
        <SearchLink />
      </div>
      <div className="flex flex-col gap-8 lg:grid lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-10">
          <ForYou region={region} />
          <CategorySections />
        </div>
        {/* Above the list from 768 px, at its right from 1024 px (ui-spec 3.9). */}
        <aside className="hidden gap-4 max-lg:order-first md:grid md:grid-cols-2 lg:grid-cols-1">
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
