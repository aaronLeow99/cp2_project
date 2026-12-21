// The Explore tab (A1.03a), after the web's /explore and /search: every published activity that has
// not started, soonest first, filtered by search term, category, area, day and price. A browse
// list, not a recommendation: it records no impressions and sends no recommendation events.
// Filters live in screen state (a1.03 decision 4). Without an area choice the list is in the home
// area. The search term is sent only after the keyboard's search key, only when it is 2 to 80
// characters, and is never logged, kept or sent as an event (a1.03 decision 9).
import { useState } from "react";
import { ScrollView, View } from "react-native";

import { VerifyEmailBanner } from "../../../../l4-features/auth/VerifyEmailBanner";
import { AreaSheet } from "../../../../l4-features/discovery/AreaSheet";
import { BrowseList } from "../../../../l4-features/discovery/BrowseList";
import { canClear, useExploreFilters } from "../../../../l4-features/discovery/browse-store";
import { SEARCH_MAX, SEARCH_MIN, presetDays, readSearchTerm, toActivityFilters } from "../../../../l4-features/discovery/explore-filters";
import { FiltersButton } from "../../../../l4-features/discovery/FiltersSheet";
import { useAreaFilter, useCategoryPrefs } from "../../../../l4-features/discovery/mobile";
import { areaLabelText } from "../../../../l4-features/discovery/area-label";
import { useCategories, useRegions } from "../../../../l4-features/onboarding/mobile";
import { isCategoryCode } from "@gatherx/i18n/metadata";
import { useAppTranslation } from "../../../../lib/i18n";
import { useTheme } from "../../../../l0-foundations";
import { AppText, Button, Row } from "../../../../l1-controls";
import { TextField } from "../../../../l2-compositions";

export default function ExploreScreen() {
  const { t } = useAppTranslation();
  const { colors, radius, space } = useTheme();
  const filters = useExploreFilters();
  const categories = useCategories();
  const prefs = useCategoryPrefs();
  const regions = useRegions();
  const area = useAreaFilter(filters.area);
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
  const name = (item: { code: string; name: string }) => (isCategoryCode(item.code) ? t(`categories:${item.code}`) : item.name);
  const pinned = (prefs.data?.category_ids ?? []).flatMap((id) => byId.get(id) ?? []);
  // A category chosen elsewhere that is not pinned shows as a temporary tab; it is not saved.
  const tabs = category && !pinned.includes(category) ? [...pinned, category] : pinned;
  const active = category?.code ?? null;

  const guide =
    search.state === "short"
      ? t("explore:search.tooShort", { count: SEARCH_MIN })
      : search.state === "long"
        ? t("explore:search.tooLong", { count: SEARCH_MAX })
        : null;

  const header = (
    <View style={{ gap: space.md }}>
      <VerifyEmailBanner />
      <TextField
        label={t("home:search.label")}
        placeholder={t("home:search.placeholder")}
        value={text}
        onChangeText={setText}
        onSubmitEditing={() => setSubmitted(text.trim())}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={SEARCH_MAX}
        accessibilityRole="search"
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" contentContainerStyle={{ gap: space.sm }}>
        <Button label={t("explore:tabs.all")} selected={active === null} accessibilityRole="tab" onPress={() => filters.setCat(null)} />
        {tabs.map((item) => (
          <Button key={item.id} label={name(item)} selected={active === item.code} accessibilityRole="tab" onPress={() => filters.setCat(item.code)} />
        ))}
      </ScrollView>
      <Row>
        <Button
          label={areaLabelText(area.label, t)}
          accessibilityLabel={`${t("explore:area.label")}: ${areaLabelText(area.label, t, true)}`}
          onPress={() => setAreaOpen(true)}
        />
        <FiltersButton when={filters.when} price={filters.price} onApply={({ when, price }) => {
          filters.setWhen(when);
          filters.setPrice(price);
        }} />
      </Row>
      {guide !== null && (
        <View
          style={{
            padding: space.xl,
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surfaceMuted,
          }}
        >
          <AppText variant="muted" style={{ textAlign: "center" }}>{guide}</AppText>
        </View>
      )}
      <AreaSheet
        visible={areaOpen}
        regions={regions.data ?? []}
        selected={area.selected}
        onSelect={filters.setArea}
        onClose={() => setAreaOpen(false)}
      />
    </View>
  );

  return (
    <BrowseList
      filters={request}
      enabled={enabled}
      categories={byId}
      canClear={canClear(filters)}
      onClear={filters.clear}
      empty={search.state === "ok" ? t("explore:search.empty", { term: search.term }) : undefined}
      header={header}
    />
  );
}
