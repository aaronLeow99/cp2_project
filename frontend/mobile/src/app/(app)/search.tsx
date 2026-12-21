// Search (A1.03a), after the web's /search: activities whose title contains the term, soonest
// first, in the chosen area, days and price. No category: search is across them. The term is sent
// only after the keyboard's search key, only when it is 2 to 80 characters, and is never logged,
// kept or sent as an event; this screen records no recommendation impressions (a1.03 decision 9).
import { useState } from "react";
import { View } from "react-native";

import { AreaSheet } from "../../l4-features/discovery/AreaSheet";
import { BrowseList } from "../../l4-features/discovery/BrowseList";
import { areaLabelText } from "../../l4-features/discovery/area-label";
import { canClear, useSearchFilters } from "../../l4-features/discovery/browse-store";
import { SEARCH_MAX, SEARCH_MIN, presetDays, readSearchTerm, toActivityFilters } from "../../l4-features/discovery/explore-filters";
import { FiltersButton } from "../../l4-features/discovery/FiltersSheet";
import { useAreaFilter } from "../../l4-features/discovery/mobile";
import { useCategories, useRegions } from "../../l4-features/onboarding/mobile";
import { useAppTranslation } from "../../lib/i18n";
import { useTheme } from "../../l0-foundations";
import { AppText, Button, Row } from "../../l1-controls";
import { TextField } from "../../l2-compositions";

export default function SearchScreen() {
  const { t } = useAppTranslation();
  const { colors, radius, space } = useTheme();
  const filters = useSearchFilters();
  const categories = useCategories();
  const regions = useRegions();
  const area = useAreaFilter(filters.area);
  const [areaOpen, setAreaOpen] = useState(false);
  const [text, setText] = useState("");
  // The term that was submitted; typing alone sends nothing.
  const [submitted, setSubmitted] = useState("");
  const search = readSearchTerm(submitted);

  const days = presetDays(filters.when, new Date());
  const request = toActivityFilters({
    areaId: area.areaId,
    q: search.state === "ok" ? search.term : undefined,
    from: days?.from ?? null,
    to: days?.to ?? null,
    price: filters.price,
  });
  const byId = new Map((categories.data ?? []).map((item) => [item.id, item]));

  const guide =
    search.state === "short"
      ? t("explore:search.tooShort", { count: SEARCH_MIN })
      : search.state === "long"
        ? t("explore:search.tooLong", { count: SEARCH_MAX })
        : search.state === "none"
          ? t("explore:search.guide")
          : null;

  const header = (
    <View style={{ gap: space.md }}>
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
      <Row>
        <Button
          label={areaLabelText(area.label, t)}
          accessibilityLabel={`${t("explore:area.label")}: ${areaLabelText(area.label, t, true)}`}
          onPress={() => setAreaOpen(true)}
        />
        <FiltersButton
          when={filters.when}
          price={filters.price}
          onApply={({ when, price }) => {
            filters.setWhen(when);
            filters.setPrice(price);
          }}
        />
      </Row>
      <AreaSheet
        visible={areaOpen}
        regions={regions.data ?? []}
        selected={area.selected}
        onSelect={filters.setArea}
        onClose={() => setAreaOpen(false)}
      />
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
    </View>
  );

  return (
    <BrowseList
      filters={request}
      enabled={search.state === "ok" && area.ready}
      categories={byId}
      canClear={canClear(filters)}
      onClear={filters.clear}
      empty={t("explore:search.empty", { term: search.term })}
      header={header}
    />
  );
}
