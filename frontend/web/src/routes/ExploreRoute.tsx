import { Plus } from "lucide-react";
import { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { Button } from "../components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import {
  isCategoryCode,
  useCategories,
  useCategoryPrefs,
  useSaveCategoryPrefs,
  type Category,
} from "../features/activities/api";
import { ActivityResults } from "../features/activities/components/ActivityResults";
import { openedFrom } from "../features/rsvp/attribution";
import { AreaPicker, useAreaFilter } from "../features/activities/components/AreaPicker";
import {
  FiltersSheet,
  PriceOptions,
  WhenOptions,
  type Choice,
} from "../features/activities/components/BrowseFilters";
import { readExploreParams, toActivityFilters } from "../features/activities/explore-filters";
import { useAppTranslation } from "../lib/i18n";

/**
 * /explore (T-W2.04): every published activity that has not started, soonest first, filtered by
 * category, area, day and price. Everything lives in the URL (web_architecture section 4), so
 * reload, back and a shared link show the same list. This is a browse list, not a recommendation:
 * it records no impressions and sends no recommendation events. The area picker (T-W2.05) writes
 * `area`; without it the list is in the home area. Below 768 px the day and price filters move into a bottom sheet so
 * the filters take one row.
 */

// The dialog loads on first open.
const PinsDialog = lazy(async () => ({
  default: (await import("../features/activities/components/PinsDialog")).PinsDialog,
}));

const ALL = "all";

// Same tab as For You.
const TAB =
  "relative h-12 shrink-0 rounded-none px-5 text-base font-medium whitespace-nowrap data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:shadow-[inset_0_-3px_0_var(--primary)]";

export function ExploreRoute() {
  const { t } = useAppTranslation();
  const headingId = useId();
  const [params, setParams] = useSearchParams();
  const read = readExploreParams(params);
  const categories = useCategories();
  const prefs = useCategoryPrefs();
  const area = useAreaFilter(read.area);
  const savePins = useSaveCategoryPrefs();
  const [pinsOpen, setPinsOpen] = useState(false);
  // Mounted from the first open on, so it can animate closed.
  const [pinsLoaded, setPinsLoaded] = useState(false);
  const plusRef = useRef<HTMLButtonElement>(null);

  // `cat` and `area` must name an active category and a known region; unknown ones leave the URL.
  const category = read.cat ? categories.data?.find(({ code }) => code === read.cat) : undefined;
  const drop = [
    ...read.invalid,
    ...(read.cat && categories.isSuccess && !category ? ["cat"] : []),
    ...(area.unknown ? ["area"] : []),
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

  // Wait until `cat` and `area` can be checked, so no request carries an unknown one.
  const enabled = (!read.cat || !categories.isPending) && area.ready;
  const filters = toActivityFilters({
    categoryId: category?.id,
    areaId: area.areaId,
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
  const choice: Choice = { from: read.from, to: read.to, price: read.price };

  const selectTab = (value: string) =>
    update((next) => (value === ALL ? next.delete("cat") : next.set("cat", value)));
  const apply = (change: Partial<Choice>) =>
    update((next) => {
      for (const key of ["from", "to", "price"] as const) {
        if (!(key in change)) continue;
        const value = change[key];
        if (value) next.set(key, value);
        else next.delete(key);
      }
    });
  const canClear = read.from !== null || read.price !== null || read.area !== null;
  const clear = () =>
    update((next) => {
      for (const key of ["from", "to", "price", "area"]) next.delete(key);
    });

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

        {/* One row below 768 px: the area and the Filters button. */}
        <div className="mt-5 flex items-center gap-2 md:flex-wrap">
          <AreaPicker
            filter={area}
            onSelect={(value) => update((next) => next.set("area", value))}
          />
          <FiltersSheet choice={choice} onApply={apply} className="md:hidden" />
          <WhenOptions choice={choice} onChange={apply} className="hidden md:flex" />
          <PriceOptions
            price={read.price}
            onChange={(price) => apply({ price })}
            className="hidden md:flex"
          />
        </div>

        <TabsContent value={tab} className="mt-8">
          <ActivityResults
            filters={filters}
            enabled={enabled}
            categories={byId}
            canClear={canClear}
            onClear={clear}
            linkState={openedFrom("explore")}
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
