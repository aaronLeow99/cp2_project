import { useEffect, useId } from "react";
import { useSearchParams } from "react-router";
import { useCategories } from "../features/activities/api";
import { ActivityResults } from "../features/activities/components/ActivityResults";
import { openedFrom } from "../features/rsvp/attribution";
import { AreaPicker, useAreaFilter } from "../features/activities/components/AreaPicker";
import {
  FiltersSheet,
  PriceOptions,
  WhenOptions,
  type Choice,
} from "../features/activities/components/BrowseFilters";
import { SearchField } from "../features/activities/components/SearchField";
import {
  SEARCH_MAX,
  SEARCH_MIN,
  readExploreParams,
  readSearchTerm,
  toActivityFilters,
} from "../features/activities/explore-filters";
import { useAppTranslation } from "../lib/i18n";

/**
 * /search?q= (T-W2.05): activities whose title contains the term, soonest first, in the chosen
 * area, days and price (no category: search is across them). Everything lives in the URL. The
 * term is sent only after Enter, only when it is 2 to 80 characters, and is never logged or sent
 * as an analytics event; this page records no recommendation impressions or events.
 */
export function SearchRoute() {
  const { t } = useAppTranslation();
  const headingId = useId();
  const [params, setParams] = useSearchParams();
  const read = readExploreParams(params);
  const search = readSearchTerm(params);
  const categories = useCategories();
  const area = useAreaFilter(read.area);

  const update = (change: (next: URLSearchParams) => void) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        change(next);
        return next;
      },
      { replace: true },
    );

  // Unknown or bad filters leave the URL, as on Explore. `cat` does not apply here.
  const drop = [...read.invalid, ...(area.unknown ? ["area"] : []), ...(read.cat ? ["cat"] : [])]
    .sort()
    .join(",");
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

  const choice: Choice = { from: read.from, to: read.to, price: read.price };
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

  const filters = toActivityFilters({
    areaId: area.areaId,
    q: search.state === "ok" ? search.term : undefined,
    from: read.from,
    to: read.to,
    price: read.price,
  });
  const byId = new Map((categories.data ?? []).map((item) => [item.id, item]));

  let body;
  if (search.state === "ok")
    body = (
      <ActivityResults
        filters={filters}
        enabled={area.ready}
        categories={byId}
        canClear={canClear}
        onClear={clear}
        empty={t("explore:search.empty", { term: search.term })}
        linkState={openedFrom("search")}
      />
    );
  else
    body = (
      <p className="rounded-lg border border-border bg-surface-muted px-6 py-10 text-center text-text-muted">
        {search.state === "short"
          ? t("explore:search.tooShort", { count: SEARCH_MIN })
          : search.state === "long"
            ? t("explore:search.tooLong", { count: SEARCH_MAX })
            : t("explore:search.guide")}
      </p>
    );

  return (
    <div className="flex flex-col gap-5">
      <h1 id={headingId} className="font-display text-2xl font-bold tracking-tight">
        {t("explore:search.title")}
      </h1>
      <SearchField
        defaultValue={search.term}
        onSearch={(term) => update((next) => (term ? next.set("q", term) : next.delete("q")))}
      />

      {/* One row below 768 px: the area and the Filters button. */}
      <div className="flex items-center gap-2 md:flex-wrap">
        <AreaPicker filter={area} onSelect={(value) => update((next) => next.set("area", value))} />
        <FiltersSheet choice={choice} onApply={apply} className="md:hidden" />
        <WhenOptions choice={choice} onChange={apply} className="hidden md:flex" />
        <PriceOptions
          price={read.price}
          onChange={(price) => apply({ price })}
          className="hidden md:flex"
        />
      </div>

      <section aria-labelledby={headingId} className="mt-3">
        {body}
      </section>
    </div>
  );
}
