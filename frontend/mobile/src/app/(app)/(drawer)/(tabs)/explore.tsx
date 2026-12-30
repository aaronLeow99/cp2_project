// Explore (A1.12), after the web's /explore: every published activity in the browse region that has not
// started, found by its title and by filters. The region is a setting (ADR 0027): the top bar changes
// it, and one line here names it. A browse list, not a recommendation: it records no impressions and
// sends no recommendation events. The search field stays in place while the list scrolls. It searches
// 250 ms after the last key, only for 2 to 80 characters; the term is never logged, stored or sent as an
// event (a1.03 decision 9).
import { useBottomTabBarHeight } from "expo-router/js-tabs";
import { View } from "react-native";

import { useTheme } from "../../../../l0-foundations";
import { AppText } from "../../../../l1-controls";
import { SearchField, Tabs } from "../../../../l2-compositions";
import { useCategoryName } from "../../../../l3-components/ActivityCard";
import { VerifyEmailBanner } from "../../../../l4-features/auth/VerifyEmailBanner";
import { useExploreFilters } from "../../../../l4-features/discovery/browse-store";
import { BrowseList, useCountText } from "../../../../l4-features/discovery/BrowseList";
import { useBrowseRegionSheet } from "../../../../l4-features/discovery/BrowseRegionSheet";
import {
  NO_FILTERS,
  SEARCH_MAX,
  SEARCH_MIN,
  chosenFilters,
  readSearchTerm,
  toActivityFilters,
  without,
  type ExploreFilters,
} from "../../../../l4-features/discovery/explore-filters";
import { useFilterNames } from "../../../../l4-features/discovery/filter-names";
import { FilterMenus } from "../../../../l4-features/discovery/FilterMenus";
import { FilterPills } from "../../../../l4-features/discovery/FilterPills";
import { useActivityFeed, useCategoryPrefs } from "../../../../l4-features/discovery/mobile";
import { NoResults, type Removal } from "../../../../l4-features/discovery/NoResults";
import { PinsEditorButton } from "../../../../l4-features/discovery/PinsEditor";
import { useBrowseRegion } from "../../../../l4-features/discovery/use-browse-region";
import { useCategories } from "../../../../l4-features/onboarding/mobile";
import { openedFrom } from "../../../../l4-features/rsvp/attribution";
import { useAppTranslation } from "../../../../lib/i18n";
import { notify } from "../../../../lib/toast-store";

const ALL = "";
const PAGE = 20;

function TypedSearch() {
  const { t } = useAppTranslation();
  const { text, setText } = useExploreFilters();
  return (
    <SearchField
      label={t("home:search.label")}
      placeholder={t("home:search.placeholder")}
      clearLabel={t("app:search.clear")}
      value={text}
      onChange={setText}
      onClear={() => setText("")}
      maxLength={SEARCH_MAX}
    />
  );
}

export default function ExploreScreen() {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const barHeight = useBottomTabBarHeight();
  // Not the text being typed: only the field below follows that, so a key does not redraw every card.
  const saved = useExploreFilters((state) => state.filters);
  const sort = useExploreFilters((state) => state.sort);
  const search = readSearchTerm(useExploreFilters((state) => state.searched));
  const { setText, setSort, apply } = useExploreFilters.getState();
  const categories = useCategories();
  const prefs = useCategoryPrefs();
  const region = useBrowseRegion();
  const { show: chooseRegion, sheet } = useBrowseRegionSheet();
  const name = useCategoryName();
  const countText = useCountText();

  const q = search.state === "ok" ? search.term : undefined;

  // A category that no longer exists shows All; the filter never sends an unknown one.
  const category = saved.cat ? categories.data?.find(({ code }) => code === saved.cat) : undefined;
  const filters: ExploreFilters = category ? saved : { ...saved, cat: null };
  const now = new Date();
  const request = (chosen: ExploreFilters, term = q) => toActivityFilters(chosen, { categoryId: chosen.cat ? category?.id : undefined, q: term, sort }, now);
  // Wait until the category can be checked, so no request goes out without it.
  const feed = useActivityFeed(request(filters), PAGE, !saved.cat || !categories.isPending);

  const byId = new Map((categories.data ?? []).map((item) => [item.id, item]));
  const pinned = (prefs.data?.category_ids ?? []).flatMap((id) => byId.get(id) ?? []);
  // A chosen category that is not pinned shows as a temporary tab; it is not saved.
  const tabs = category && !pinned.includes(category) ? [...pinned, category] : pinned;

  const names = useFilterNames(filters, category && name(category));
  const chosen = chosenFilters(filters).map((key) => ({ key, name: names[key] ?? "", remove: () => apply({ [key]: NO_FILTERS[key] }) }));
  const removals: Removal[] = [
    ...chosen.map(({ key, ...rest }) => ({ ...rest, request: request(without(filters, key)) })),
    ...(q ? [{ name: t("explore:search.term", { term: q }), request: request(filters, ""), remove: () => setText("") }] : []),
  ];

  const clearAll = () => {
    apply(NO_FILTERS);
    setText("");
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ gap: space.xs, paddingHorizontal: space.lg, paddingVertical: space.sm }}>
        <View style={{ flexDirection: "row" }}>
          <TypedSearch />
        </View>
        {(search.state === "short" || search.state === "long") && (
          <AppText variant="muted" accessibilityLiveRegion="polite" style={{ paddingHorizontal: space.lg }}>
            {search.state === "short" ? t("explore:search.short", { count: SEARCH_MIN }) : t("explore:search.tooLong", { count: SEARCH_MAX })}
          </AppText>
        )}
      </View>
      <BrowseList
        feed={feed}
        categories={byId}
        empty={<NoResults region={region?.full ?? t("app:region.yours")} removals={removals} onClear={clearAll} onRegion={chooseRegion} />}
        from={openedFrom(q ? "search" : "explore")}
        bottomInset={barHeight}
        header={
          <>
            <VerifyEmailBanner />
            <View style={{ marginHorizontal: -space.lg }}>
              <Tabs
                items={[{ key: ALL, label: t("explore:tabs.all") }, ...tabs.map((item) => ({ key: item.code, label: name(item) }))]}
                value={category?.code ?? ALL}
                onChange={(code) => apply({ cat: code === ALL ? null : code })}
                trailing={
                  <PinsEditorButton
                    onSaved={(unpinned) => {
                      if (unpinned.length > 0) notify("success", t("explore:pins.unpinnedLegacy", { names: unpinned.join(", ") }));
                    }}
                  />
                }
              />
            </View>
            <FilterMenus
              browse={{ filters, sort, apply, setSort }}
              names={names}
              categories={categories.data ?? []}
              result={feed.data && !feed.isPlaceholderData ? t("explore:filters.show", { result: countText(feed) }) : t("explore:filters.showing")}
            />
            <FilterPills pills={chosen.map(({ key, name: label, remove }) => ({ key, label, onRemove: remove }))} onClear={() => apply(NO_FILTERS)} />
            {/* Its line is there from the start, so nothing moves when the name arrives. */}
            <AppText variant="muted">{region ? t("app:region.activitiesIn", { region: region.full }) : " "}</AppText>
          </>
        }
      />
      {sheet}
    </View>
  );
}
