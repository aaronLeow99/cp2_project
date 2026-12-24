// Explore (A1.03), after the web's /explore and /search: every published activity that has not
// started, soonest first, filtered by search term, category, area, day and price. A browse list, not
// a recommendation: it records no impressions and sends no recommendation events. The search field
// and the filter button stay in place while the list scrolls. Without an area choice the list is in
// the home area. The term is sent only after the keyboard's search key, only when it is 2 to 80
// characters, and is never logged, kept or sent as an event (a1.03 decision 9).
import { useBottomTabBarHeight } from "expo-router/js-tabs";
import { useState } from "react";
import { View } from "react-native";

import { useTheme } from "../../../../l0-foundations";
import { Button } from "../../../../l1-controls";
import { EmptyState, SearchField, Tabs } from "../../../../l2-compositions";
import { useCategoryName } from "../../../../l3-components/ActivityCard";
import { VerifyEmailBanner } from "../../../../l4-features/auth/VerifyEmailBanner";
import { areaLabelText } from "../../../../l4-features/discovery/area-label";
import { AreaSheet } from "../../../../l4-features/discovery/AreaSheet";
import { canClear, useExploreFilters } from "../../../../l4-features/discovery/browse-store";
import { BrowseList } from "../../../../l4-features/discovery/BrowseList";
import { SEARCH_MAX, SEARCH_MIN, presetDays, readSearchTerm, toActivityFilters } from "../../../../l4-features/discovery/explore-filters";
import { FilterPills, type FilterPill } from "../../../../l4-features/discovery/FilterPills";
import { FiltersButton } from "../../../../l4-features/discovery/FiltersSheet";
import { useAreaFilter, useCategoryPrefs } from "../../../../l4-features/discovery/mobile";
import { PinsEditorButton } from "../../../../l4-features/discovery/PinsEditor";
import { useCategories, useRegions } from "../../../../l4-features/onboarding/mobile";
import { openedFrom } from "../../../../l4-features/rsvp/attribution";
import { useAppTranslation } from "../../../../lib/i18n";
import { notify } from "../../../../lib/toast-store";

const ALL = "";

export default function ExploreScreen() {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const barHeight = useBottomTabBarHeight();
  const filters = useExploreFilters();
  const categories = useCategories();
  const prefs = useCategoryPrefs();
  const regions = useRegions();
  const area = useAreaFilter(filters.area);
  const name = useCategoryName();
  const [areaOpen, setAreaOpen] = useState(false);
  const [text, setText] = useState("");
  // The term that was submitted; typing alone sends nothing.
  const [submitted, setSubmitted] = useState("");
  const search = readSearchTerm(submitted);

  // A category that no longer exists shows All; the filter never sends an unknown one.
  const category = filters.cat ? categories.data?.find(({ code }) => code === filters.cat) : undefined;
  const enabled = (!filters.cat || !categories.isPending) && area.ready && (search.state === "none" || search.state === "ok");
  const days = presetDays(filters.when, new Date());
  const request = toActivityFilters({
    categoryId: category?.id,
    areaId: area.areaId,
    q: search.state === "ok" ? search.term : undefined,
    from: days?.from ?? null,
    to: days?.to ?? null,
    price: filters.price,
  });

  const byId = new Map((categories.data ?? []).map((item) => [item.id, item]));
  const pinned = (prefs.data?.category_ids ?? []).flatMap((id) => byId.get(id) ?? []);
  // A category chosen elsewhere that is not pinned shows as a temporary tab; it is not saved.
  const tabs = category && !pinned.includes(category) ? [...pinned, category] : pinned;

  const pills: FilterPill[] = [];
  if (filters.when !== "any") pills.push({ key: "when", label: t(`explore:when.${filters.when}`), onRemove: () => filters.setWhen("any") });
  if (filters.price !== null) pills.push({ key: "price", label: t(`explore:price.${filters.price}`), onRemove: () => filters.setPrice(null) });

  const guide =
    search.state === "short"
      ? t("explore:search.tooShort", { count: SEARCH_MIN })
      : search.state === "long"
        ? t("explore:search.tooLong", { count: SEARCH_MAX })
        : null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm }}>
        <SearchField
          label={t("home:search.label")}
          placeholder={t("home:search.placeholder")}
          clearLabel={t("app:search.clear")}
          value={text}
          onChange={setText}
          onSubmit={() => setSubmitted(text.trim())}
          onClear={() => {
            setText("");
            setSubmitted("");
          }}
          maxLength={SEARCH_MAX}
        />
        <FiltersButton
          when={filters.when}
          price={filters.price}
          onApply={({ when, price }) => {
            filters.setWhen(when);
            filters.setPrice(price);
          }}
        />
      </View>
      <BrowseList
        filters={request}
        enabled={enabled}
        categories={byId}
        canClear={canClear(filters)}
        onClear={filters.clear}
        empty={search.state === "ok" ? t("explore:search.empty", { term: search.term }) : undefined}
        from={openedFrom(search.state === "ok" ? "search" : "explore")}
        bottomInset={barHeight}
        header={
          <>
            <VerifyEmailBanner />
            <View style={{ marginHorizontal: -space.lg }}>
              <Tabs
                items={[{ key: ALL, label: t("explore:tabs.all") }, ...tabs.map((item) => ({ key: item.code, label: name(item) }))]}
                value={category?.code ?? ALL}
                onChange={(code) => filters.setCat(code === ALL ? null : code)}
                trailing={
                  <PinsEditorButton
                    onSaved={(names) => {
                      if (names.length > 0) notify("success", t("explore:pins.unpinnedLegacy", { names: names.join(", ") }));
                    }}
                  />
                }
              />
            </View>
            <View style={{ alignItems: "flex-start" }}>
              <Button
                variant="outline"
                label={`${t("explore:area.label")}: ${areaLabelText(area.label, t)}`}
                accessibilityLabel={`${t("explore:area.label")}: ${areaLabelText(area.label, t, true)}`}
                onPress={() => setAreaOpen(true)}
              />
            </View>
            <FilterPills pills={pills} onClear={filters.clear} />
            {guide !== null && <EmptyState message={guide} />}
          </>
        }
      />
      <AreaSheet
        visible={areaOpen}
        regions={regions.data ?? []}
        selected={area.selected}
        onSelect={filters.setArea}
        onClose={() => setAreaOpen(false)}
      />
    </View>
  );
}
