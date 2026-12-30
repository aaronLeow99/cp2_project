// Filters of Explore (A1.12), after the web's MoreFilters: weekend, time of day, price, seats left and
// sort, in one sheet. The pill that opens it is also the button of the menus beside it.
import ChevronDown from "lucide-react-native/icons/chevron-down";
import SlidersHorizontal from "lucide-react-native/icons/sliders-horizontal";
import type { LucideIcon } from "lucide-react-native";
import { createElement, useState } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button, PressableScale, Row } from "../../l1-controls";
import { Chip, Sheet, SwitchRow } from "../../l2-compositions";
import { useAppTranslation } from "../../lib/i18n";
import type { BrowseState } from "./browse-store";
import { PRICE_LIMITS, SEATS_LEFT, SORTS, TIMES, chosenFilters, type FilterKey } from "./explore-filters";
import { usePriceLimit } from "./filter-names";

/** The filters behind the Filters button; the others have their own. */
const IN_SHEET: readonly FilterKey[] = ["weekend", "time", "price", "seats"];

export type FiltersProps = {
  browse: Pick<BrowseState, "filters" | "sort" | "apply" | "setSort">;
  /** The button that closes Filters, with the count of what is chosen now. */
  result: string;
};

type PillProps = { label: string; chosen?: string; icon?: LucideIcon; badge?: number; open: boolean; onPress: () => void };

/** The button of a menu: what is chosen, or the name of the filter; both to a screen reader. */
export function MenuPill({ label, chosen, icon, badge = 0, open, onPress }: PillProps) {
  const { t } = useAppTranslation();
  const { colors, fonts, space } = useTheme();
  const words = badge > 0 ? `${label} ${t("explore:filters.selected", { count: badge })}` : chosen ? `${label}: ${chosen}` : label;
  return (
    <PressableScale
      radius={24}
      accessibilityRole="button"
      accessibilityLabel={words}
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      style={{
        minHeight: 48,
        flexDirection: "row",
        alignItems: "center",
        gap: space.sm,
        paddingHorizontal: space.lg,
        borderWidth: 1,
        borderColor: chosen || badge > 0 ? colors.text : colors.input,
        backgroundColor: colors.surface,
      }}
    >
      {icon && createElement(icon, { size: 16, strokeWidth: 1.75, color: colors.text })}
      <AppText style={{ fontFamily: chosen ? fonts.semibold : fonts.medium, fontSize: 14 }}>{chosen ?? label}</AppText>
      {badge > 0 && (
        <View style={{ minWidth: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary }}>
          <AppText maxFontSizeMultiplier={1.2} style={{ color: colors.primaryFg, fontFamily: fonts.semibold, fontSize: 11, lineHeight: 16 }}>{badge}</AppText>
        </View>
      )}
      {!icon && createElement(ChevronDown, { size: 16, strokeWidth: 1.75, color: colors.textMuted })}
    </PressableScale>
  );
}

type ChoicesProps<T> = { label: string; options: readonly { value: T; label: string }[]; value: T; onChange: (value: T) => void };

/** A labelled row of choices, exactly one of them chosen. */
function Choices<T extends string | number | null>({ label, options, value, onChange }: ChoicesProps<T>) {
  const { space } = useTheme();
  return (
    <View style={{ gap: space.sm }}>
      <AppText variant="label">{label}</AppText>
      <Row accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map((option) => (
          <Chip key={String(option.value)} label={option.label} selected={option.value === value} onPress={() => onChange(option.value)} />
        ))}
      </Row>
    </View>
  );
}

/** Weekend, time of day, price, seats left and sort. */
export function MoreFilters({ browse: { filters, sort, apply, setSort }, result }: FiltersProps) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const upTo = usePriceLimit();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const count = chosenFilters(filters).filter((key) => IN_SHEET.includes(key)).length;
  return (
    <>
      <MenuPill label={t("explore:filters.open")} icon={SlidersHorizontal} badge={count} open={open} onPress={() => setOpen(true)} />
      <Sheet visible={open} title={t("explore:filters.title")} onClose={close} closeLabel={t("common:close")} footer={<Button variant="primary" label={result} onPress={close} />}>
        <View style={{ gap: space.xl }}>
          <SwitchRow title={t("explore:when.weekend")} on={filters.weekend} onChange={(weekend) => apply({ weekend })} />
          <Choices
            label={t("explore:time.label")}
            options={[{ value: null, label: t("explore:time.any") }, ...TIMES.map((value) => ({ value, label: t(`explore:time.${value}`) }))]}
            value={filters.time}
            onChange={(time) => apply({ time })}
          />
          <Choices
            label={t("explore:price.label")}
            options={[
              { value: null, label: t("explore:price.any") },
              { value: "free" as const, label: t("explore:price.free") },
              ...PRICE_LIMITS.map((value) => ({ value, label: upTo(value) })),
            ]}
            value={filters.price}
            onChange={(price) => apply({ price })}
          />
          <Choices
            label={t("explore:seats.label")}
            options={[{ value: null, label: t("explore:seats.any") }, ...SEATS_LEFT.map((value) => ({ value, label: t("explore:seats.atLeast", { count: value }) }))]}
            value={filters.seats}
            onChange={(seats) => apply({ seats })}
          />
          <Choices label={t("explore:sort.label")} options={SORTS.map((value) => ({ value, label: t(`explore:sort.${value}`) }))} value={sort} onChange={setSort} />
        </View>
      </Sheet>
    </>
  );
}
