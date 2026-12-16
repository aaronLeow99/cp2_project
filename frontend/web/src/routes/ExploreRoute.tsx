import { MapPin, Plus } from "lucide-react";
import { lazy, Suspense, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { ActivityCard, ActivityCardSkeleton } from "../components/common/ActivityCard";
import { Button } from "../components/ui/button";
import { Skeleton } from "../components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import {
  isCategoryCode,
  useActivityFeed,
  useCategories,
  useCategoryPrefs,
  useSaveCategoryPrefs,
  type Category,
} from "../features/activities/api";
import {
  PRICES,
  WHEN_PRESETS,
  presetDays,
  presetOf,
  readExploreParams,
  toActivityFilters,
  type Price,
  type When,
} from "../features/activities/explore-filters";
import { useViewerRoles } from "../features/activities/hooks/useViewerRole";
import { useSession } from "../features/auth/api";
import { useRegions, type Region } from "../features/onboarding/api";
import { cn } from "../lib/cn";
import { useAppTranslation } from "../lib/i18n";

/**
 * /explore (T-W2.04): every published activity that has not started, soonest first, filtered by
 * category, area, day and price. Everything lives in the URL (web_architecture section 4), so
 * reload, back and a shared link show the same list. This is a browse list, not a recommendation:
 * it records no impressions and sends no recommendation events. The area is read-only until the
 * picker arrives with T-W2.05.
 */

// The dialog loads on first open.
const PinsDialog = lazy(async () => ({
  default: (await import("../features/activities/components/PinsDialog")).PinsDialog,
}));

const PAGE = 20;
const ALL = "all";

// Same tab and grid as For You.
const TAB =
  "relative h-12 shrink-0 rounded-none px-5 text-base font-medium whitespace-nowrap data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:shadow-[inset_0_-3px_0_var(--primary)]";
const GRID = "grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(170px,1fr))]";
// Pills: 44 px on touch, 40 px from the tablet layout up (ui-spec).
const PILL =
  "inline-flex h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium whitespace-nowrap md:h-10";

function areaLabel(regions: Region[], area: Region): string {
  const state = regions.find((region) => region.id === area.parent_id);
  return state ? `${state.name} · ${area.name}` : area.name;
}

function Chip({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        PILL,
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        pressed
          ? "border-text bg-text text-surface"
          : "border-input bg-surface text-text hover:bg-surface-muted",
      )}
    >
      {children}
    </button>
  );
}

function List({
  filters,
  enabled,
  categories,
  canClear,
  onClear,
}: {
  filters: ReturnType<typeof toActivityFilters>;
  enabled: boolean;
  categories: Map<string, Category>;
  canClear: boolean;
  onClear: () => void;
}) {
  const { t } = useAppTranslation();
  const feed = useActivityFeed(filters, PAGE, enabled);
  const roleOf = useViewerRoles();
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
        <p>{t("explore:empty")}</p>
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
          const role = roleOf(activity);
          return (
            <ActivityCard
              key={activity.id}
              activity={activity}
              category={categories.get(activity.category_id)}
              tag={
                role?.kind === "host" ? "hosting" : role?.kind === "member" ? "member" : undefined
              }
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

export function ExploreRoute() {
  const { t } = useAppTranslation();
  const headingId = useId();
  const [params, setParams] = useSearchParams();
  const read = readExploreParams(params);
  const session = useSession();
  const categories = useCategories();
  const prefs = useCategoryPrefs();
  const regions = useRegions();
  const savePins = useSaveCategoryPrefs();
  const [pinsOpen, setPinsOpen] = useState(false);
  // Mounted from the first open on, so it can animate closed.
  const [pinsLoaded, setPinsLoaded] = useState(false);
  const plusRef = useRef<HTMLButtonElement>(null);
  const now = new Date();

  // `cat` and `area` must name an active category and a known region; unknown ones leave the URL.
  const category = read.cat ? categories.data?.find(({ code }) => code === read.cat) : undefined;
  const urlArea = read.area ? regions.data?.find(({ id }) => id === read.area) : undefined;
  const drop = [
    ...read.invalid,
    ...(read.cat && categories.isSuccess && !category ? ["cat"] : []),
    ...(read.area && regions.isSuccess && !urlArea ? ["area"] : []),
  ].join(",");
  useEffect(() => {
    if (!drop) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const key of drop.split(",")) next.delete(key);
        return next;
      },
      { replace: true },
    );
  }, [drop, setParams]);

  const update = (change: (next: URLSearchParams) => void) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        change(next);
        return next;
      },
      { replace: true },
    );

  const homeAreaId = session.data?.home_area_id ?? undefined;
  // An unknown `area` falls back to the home area at once, not only after it leaves the URL.
  const areaId = urlArea?.id ?? homeAreaId;
  const area = areaId ? regions.data?.find(({ id }) => id === areaId) : undefined;
  // Wait until `cat` and `area` can be checked, so no request carries an unknown one.
  const enabled = (!read.cat || !categories.isPending) && (!read.area || !regions.isPending);
  const filters = toActivityFilters({
    categoryId: category?.id,
    areaId,
    from: read.from,
    to: read.to,
    price: read.price,
  });

  const byId = new Map((categories.data ?? []).map((item) => [item.id, item]));
  const name = (item: Category) =>
    isCategoryCode(item.code) ? t(`categories:${item.code}`) : item.name;
  const pinned = (prefs.data?.category_ids ?? []).flatMap((id) => byId.get(id) ?? []);
  // A category from the URL that is not pinned shows as a temporary tab; it is not saved.
  const tabs = category && !pinned.includes(category) ? [...pinned, category] : pinned;
  // An unknown `cat` shows All at once, before it leaves the URL.
  const tab = category?.code ?? (read.cat && categories.isPending ? read.cat : ALL);
  const when = presetOf(read.from, read.to, now);

  const selectTab = (value: string) =>
    update((next) => (value === ALL ? next.delete("cat") : next.set("cat", value)));
  const selectWhen = (value: When) =>
    update((next) => {
      const days = presetDays(value, new Date());
      if (days) {
        next.set("from", days.from);
        next.set("to", days.to);
      } else {
        next.delete("from");
        next.delete("to");
      }
    });
  const selectPrice = (value: Price | null) =>
    update((next) => (value ? next.set("price", value) : next.delete("price")));
  const canClear = read.from !== null || read.price !== null || read.area !== null;
  const clear = () =>
    update((next) => {
      for (const key of ["from", "to", "price", "area"]) next.delete(key);
    });

  let areaText: ReactNode;
  if (!areaId && !read.area) areaText = t("explore:area.all");
  else if (area && regions.data) areaText = areaLabel(regions.data, area);
  else if (regions.isError || (regions.isSuccess && !area)) areaText = t("explore:area.all");
  else areaText = <Skeleton className="h-4 w-24" />;

  return (
    <div className="flex flex-col gap-5">
      <h1 id={headingId} className="font-display text-2xl font-bold tracking-tight">
        {t("nav:explore")}
      </h1>

      <Tabs value={tab} onValueChange={selectTab}>
        <div className="flex items-center gap-2 border-b border-border">
          <TabsList
            aria-label={t("explore:tabs.label")}
            className="flex min-w-0 flex-1 gap-1 overflow-x-auto rounded-none bg-transparent p-0"
          >
            <TabsTrigger value={ALL} className={TAB}>
              {t("explore:tabs.all")}
            </TabsTrigger>
            {tabs.map((item) => (
              <TabsTrigger key={item.id} value={item.code} className={TAB}>
                {name(item)}
              </TabsTrigger>
            ))}
          </TabsList>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("explore:pins.edit")}
            aria-haspopup="dialog"
            disabled={!categories.isSuccess || !prefs.isSuccess}
            ref={plusRef}
            onClick={() => {
              setPinsLoaded(true);
              setPinsOpen(true);
            }}
            className="shrink-0"
          >
            <Plus aria-hidden="true" className="size-5" />
          </Button>
        </div>
        {savePins.isError && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {t("errors:explore.pinsFailed")}
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          {/* Read-only until the area picker (T-W2.05). */}
          <p className={cn(PILL, "border-input bg-surface font-semibold text-text")}>
            <MapPin aria-hidden="true" className="size-4" />
            <span className="sr-only">{t("explore:area.label")}: </span>
            {areaText}
          </p>
          <div role="group" aria-label={t("explore:when.label")} className="flex flex-wrap gap-2">
            {WHEN_PRESETS.map((value) => (
              <Chip key={value} pressed={when === value} onClick={() => selectWhen(value)}>
                {t(`explore:when.${value}`)}
              </Chip>
            ))}
          </div>
          <div role="group" aria-label={t("explore:price.label")} className="flex flex-wrap gap-2">
            <Chip pressed={read.price === null} onClick={() => selectPrice(null)}>
              {t("explore:price.any")}
            </Chip>
            {PRICES.map((value) => (
              <Chip key={value} pressed={read.price === value} onClick={() => selectPrice(value)}>
                {t(`explore:price.${value}`)}
              </Chip>
            ))}
          </div>
        </div>

        <TabsContent value={tab} className="mt-8">
          <List
            filters={filters}
            enabled={enabled}
            categories={byId}
            canClear={canClear}
            onClear={clear}
          />
        </TabsContent>
      </Tabs>

      {pinsLoaded && categories.data && prefs.data && (
        <Suspense fallback={null}>
          <PinsDialog
            open={pinsOpen}
            onOpenChange={setPinsOpen}
            returnFocus={() => plusRef.current?.focus()}
            categories={categories.data}
            pinned={prefs.data.category_ids}
            onSave={(ids) => {
              setPinsOpen(false);
              savePins.mutate(ids);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
