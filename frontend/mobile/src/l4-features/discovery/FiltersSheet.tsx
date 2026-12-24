// The day and price filters of the browse lists (Explore, Search), after the web's BrowseFilters:
// a Filters button that opens a sheet on a phone. The choices are applied with Apply.
import SlidersHorizontal from "lucide-react-native/icons/sliders-horizontal";
import { createElement, useState } from "react";
import { View } from "react-native";

import { useAppTranslation } from "../../lib/i18n";
import { useTheme } from "../../l0-foundations";
import { AppText, Button, IconButton, Row } from "../../l1-controls";
import { Chip, Sheet } from "../../l2-compositions";
import { PRICES, WHEN_PRESETS, type Price, type When } from "./explore-filters";

type Props = {
  when: When;
  price: Price | null;
  onApply: (choice: { when: When; price: Price | null }) => void;
};

export function FiltersButton({ when, price, onApply }: Props) {
  const { t } = useAppTranslation();
  const { colors, fonts, space } = useTheme();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ when, price });
  const selected = (when !== "any" ? 1 : 0) + (price !== null ? 1 : 0);
  const label = selected > 0 ? `${t("explore:filters.open")} ${t("explore:filters.selected", { count: selected })}` : t("explore:filters.open");
  const show = () => {
    setDraft({ when, price });
    setOpen(true);
  };
  return (
    <>
      <View>
        <IconButton accessibilityLabel={label} onPress={show} backgroundColor={colors.surfaceMuted}>
          {createElement(SlidersHorizontal, { size: 20, strokeWidth: 1.75, color: colors.text })}
        </IconButton>
        {selected > 0 && (
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={{ position: "absolute", top: -2, right: -2, minWidth: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary }}
          >
            <AppText maxFontSizeMultiplier={1.2} style={{ color: colors.primaryFg, fontFamily: fonts.semibold, fontSize: 11, lineHeight: 16 }}>{selected}</AppText>
          </View>
        )}
      </View>
      <Sheet
        visible={open}
        title={t("explore:filters.title")}
        onClose={() => setOpen(false)}
        closeLabel={t("common:close")}
        footer={
          <Button
            variant="primary"
            label={t("explore:filters.apply")}
            onPress={() => {
              onApply(draft);
              setOpen(false);
            }}
          />
        }
      >
        <View style={{ gap: space.sm }}>
          <AppText variant="label">{t("explore:when.label")}</AppText>
          <Row accessibilityRole="radiogroup">
            {WHEN_PRESETS.map((value) => (
              <Chip key={value} label={t(`explore:when.${value}`)} selected={draft.when === value} onPress={() => setDraft({ ...draft, when: value })} />
            ))}
          </Row>
          <AppText variant="label">{t("explore:price.label")}</AppText>
          <Row accessibilityRole="radiogroup">
            <Chip label={t("explore:price.any")} selected={draft.price === null} onPress={() => setDraft({ ...draft, price: null })} />
            {PRICES.map((value) => (
              <Chip key={value} label={t(`explore:price.${value}`)} selected={draft.price === value} onPress={() => setDraft({ ...draft, price: value })} />
            ))}
          </Row>
          <Button variant="link" label={t("explore:filters.clear")} onPress={() => setDraft({ when: "any", price: null })} />
        </View>
      </Sheet>
    </>
  );
}
