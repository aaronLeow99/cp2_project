import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigationType } from "react-router";
import { opensSearch } from "../components/common/search-link";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import {
  isCategoryCode,
  useActivityFeed,
  useCategories,
  useCategoryPrefs,
  type Category,
} from "../features/activities/api";
import {
  ActivityResults,
  useCountText,
  type Removal,
} from "../features/activities/components/ActivityResults";
import {
  ChosenFilters,
  DateMenu,
  FilterMenu,
  MoreFilters,
  useFilterNames,
} from "../features/activities/components/BrowseFilters";
import { CategoryEditorButton } from "../features/activities/components/CategoryEditorButton";
import { SearchField } from "../features/activities/components/SearchField";
import {
  LEVELS,
  NO_FILTERS,
  SEARCH_MAX,
  SEARCH_MIN,
  chosenFilters,
  cleared,
  readExploreParams,
  readSearchTerm,
  toBrowseQuery,
  writeFilters,
  type ExploreFilters,
} from "../features/activities/explore-filters";
import { useBrowseRegion } from "../features/activities/hooks/useBrowseRegion";
import { useUrlParams } from "../features/activities/hooks/useUrlParams";
import { openedFrom } from "../features/rsvp/attribution";
import { useAppTranslation } from "../lib/i18n";

/**
 * /explore (ui-spec 11, D-39): every published activity in the user's browse region that has not
 * started, found by its title and by filters. Search and filters live in the URL and replace it, so
 * reload, Back and a shared link show the same list, and Back leaves the page in one step. The
 * region is a setting (ADR 0027): the page names it and has no control for it. This is a browse
 * list, not a recommendation: it records no impressions and sends no recommendation events.
 */

const ALL = "all";
const PAGE = 20;

const TAB =
  "relative h-12 shrink-0 rounded-none px-5 text-label whitespace-nowrap data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:shadow-[inset_0_-3px_0_var(--primary)]";

export function ExploreRoute() {
  const { t } = useAppTranslation();
  const [params, update] = useUrlParams();
  const { filters, sort, invalid } = readExploreParams(params);
  const search = readSearchTerm(params);
  const q = search.state === "ok" ? search.term : undefined;
  const categories = useCategories();
  const prefs = useCategoryPrefs();
  const region = useBrowseRegion();
  // Coming back to the page, the place in the list matters, not the field.
  const returning = useNavigationType() === "POP";
  // As the page was opened: a window over it is a navigation too.
  const { state } = useLocation();
  const [pressedSearch] = useState(opensSearch(state) && !returning);
  const filtersButton = useRef<HTMLButtonElement>(null);
  const summary = useRef<HTMLParagraphElement>(null);

  // `cat` must name an active category; unknown values leave the URL.
  const category = filters.cat
    ? categories.data?.find(({ code }) => code === filters.cat)
    : undefined;
  const drop = [...invalid, ...(filters.cat && categories.isSuccess && !category ? ["cat"] : [])]
    .sort()
    .join(",");
  useEffect(() => {
    if (drop) update((next) => drop.split(",").forEach((key) => next.delete(key)));
  }, [drop, update]);

  const query = (chosen: ExploreFilters, term = q) =>
    toBrowseQuery(chosen, { categoryId: chosen.cat ? category?.id : undefined, q: term, sort });
  // Wait until `cat` can be checked, so no request carries an unknown one.
  const feed = useActivityFeed(query(filters), PAGE, !filters.cat || !categories.isPending);
  const countText = useCountText();

  const byId = new Map((categories.data ?? []).map((item) => [item.id, item]));
  const name = (item: Category) =>
    isCategoryCode(item.code) ? t(`categories:${item.code}`) : item.name;
  const pinned = (prefs.data?.category_ids ?? []).flatMap((id) => byId.get(id) ?? []);
  // A chosen category that is not pinned shows as a temporary tab; it is not saved.
  const tabs = category && !pinned.includes(category) ? [...pinned, category] : pinned;
  // An unknown `cat` shows All at once, before it leaves the URL.
  const tab = category?.code ?? (filters.cat && categories.isPending ? filters.cat : ALL);

  const apply = (change: Partial<ExploreFilters>) => update((next) => writeFilters(next, change));
  const checked = category || !filters.cat ? filters : { ...filters, cat: null };
  const chosen = chosenFilters(checked);
  const names = useFilterNames(checked, category ? name(category) : null);
  const removals: Removal[] = [
    ...chosen.map((key) => {
      const change = cleared(key);
      return {
        name: names[key],
        query: query({ ...checked, ...change }),
        remove: () => apply(change),
      };
    }),
    ...(q
      ? [
          {
            name: t("explore:search.term", { term: q }),
            query: toBrowseQuery(checked, { categoryId: category?.id, sort }),
            remove: () => update((next) => next.delete("q")),
          },
        ]
      : []),
  ];
  const toFiltersButton = useCallback(() => filtersButton.current?.focus(), []);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="text-h1">{t("nav:explore")}</h1>
        {/* Its line is there from the start, so nothing moves when the name arrives. */}
        <p className="min-h-6 text-body text-text-muted">
          {region && t("explore:region", { region })}
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <SearchField
          value={search.term}
          focused={pressedSearch}
          onSearch={(term) => update((next) => (term ? next.set("q", term) : next.delete("q")))}
        />
        {(search.state === "short" || search.state === "long") && (
          <p role="status" className="px-4 text-meta text-text-muted">
            {search.state === "short"
              ? t("explore:search.short", { count: SEARCH_MIN })
              : t("explore:search.tooLong", { count: SEARCH_MAX })}
          </p>
        )}
      </div>

      <Tabs value={tab} onValueChange={(value) => apply({ cat: value === ALL ? null : value })}>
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
          <CategoryEditorButton className="shrink-0" />
        </div>

        <TabsContent value={tab} className="mt-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <FilterMenu
              label={t("explore:category.label")}
              any={t("explore:category.any")}
              options={(categories.data ?? []).map((item) => ({
                value: item.code,
                label: name(item),
              }))}
              value={category?.code ?? null}
              onChange={(cat) => apply({ cat })}
            />
            <DateMenu from={filters.from} to={filters.to} onChange={apply} />
            <FilterMenu
              label={t("explore:level.label")}
              any={t("explore:level.any")}
              options={LEVELS.map((value) => ({ value, label: t(`common:levels.${value}`) }))}
              value={filters.level}
              onChange={(level) => apply({ level })}
            />
            <MoreFilters
              buttonRef={filtersButton}
              filters={filters}
              sort={sort}
              onChange={apply}
              onSort={(value) =>
                update((next) =>
                  value === "soonest" ? next.delete("sort") : next.set("sort", value),
                )
              }
              result={
                feed.data && !feed.isPlaceholderData
                  ? t("explore:filters.show", { result: countText(feed) })
                  : t("explore:filters.showing")
              }
            />
          </div>
          <ChosenFilters
            chosen={chosen}
            names={names}
            onRemove={(key) => apply(cleared(key))}
            onClear={() => apply(NO_FILTERS)}
            after={toFiltersButton}
          />
          <ActivityResults
            feed={feed}
            categories={byId}
            region={region ?? t("home:region")}
            removals={removals}
            onClear={() =>
              update((next) => {
                writeFilters(next, NO_FILTERS);
                next.delete("q");
              })
            }
            linkState={openedFrom(q ? "search" : "explore")}
            summaryRef={summary}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
