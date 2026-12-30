// The row of filters under Explore's tabs (A1.12), after the web's BrowseFilters: category, date and
// level, each opening a sheet, then Filters with the rest. Each choice applies at once, so the count
// always belongs to what is chosen.
import { isCategoryCode } from "@gatherx/i18n/metadata";
import { useState } from "react";
import { ScrollView, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Row } from "../../l1-controls";
import { Chip, MonthGrid, RadioRows, Sheet } from "../../l2-compositions";
import { ACTIVITY_LEVELS } from "../../lib/activity-facts";
import { useAppTranslation } from "../../lib/i18n";
import { monthOf } from "../../lib/month-grid";
import type { Category } from "../onboarding/api";
import { DATE_PRESETS, choiceOf, daysOf, today, type DateChoice } from "./explore-filters";
import type { FilterNames } from "./filter-names";
import { MenuPill, MoreFilters, type FiltersProps } from "./FiltersSheet";

type Props = FiltersProps & {
  names: FilterNames;
  categories: readonly Category[];
};

export function FilterMenus({ browse, names, categories, result }: Props) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const { filters, apply } = browse;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={{ marginHorizontal: -space.lg }}
      contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg }}
    >
      <OptionMenu
        label={t("explore:category.label")}
        any={t("explore:category.any")}
        options={categories.map(({ code, name }) => ({ value: code, label: isCategoryCode(code) ? t(`categories:${code}`) : name }))}
        value={names.cat ? filters.cat : null}
        onChange={(cat) => apply({ cat })}
      />
      <DateMenu date={filters.date} name={names.date} onChange={(date) => apply({ date })} />
      <OptionMenu
        label={t("explore:level.label")}
        any={t("explore:level.any")}
        options={ACTIVITY_LEVELS.map((level) => ({ value: level, label: t(`common:levels.${level}`) }))}
        value={filters.level}
        onChange={(level) => apply({ level })}
      />
      <MoreFilters browse={browse} result={result} />
    </ScrollView>
  );
}

type OptionMenuProps<T extends string> = {
  label: string;
  /** The row that takes the filter away. */
  any: string;
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (value: T | null) => void;
};

/** One choice from a list: the category or the level. */
function OptionMenu<T extends string>({ label, any, options, value, onChange }: OptionMenuProps<T>) {
  const { t } = useAppTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <MenuPill label={label} chosen={options.find((option) => option.value === value)?.label} open={open} onPress={() => setOpen(true)} />
      <Sheet visible={open} title={label} onClose={() => setOpen(false)} closeLabel={t("common:close")}>
        <RadioRows
          label={label}
          options={[{ value: "", label: any }, ...options]}
          value={value ?? ""}
          onChange={(next) => {
            onChange(options.find((option) => option.value === next)?.value ?? null);
            setOpen(false);
          }}
        />
      </Sheet>
    </>
  );
}

type DateProps = { date: DateChoice | null; onChange: (date: DateChoice | null) => void };

/** The date: a few common answers, or one day of the calendar. */
function DateMenu({ name, ...choice }: DateProps & { name?: string }) {
  const { t } = useAppTranslation();
  const [open, setOpen] = useState(false);
  const label = t("explore:date.label");
  return (
    <>
      <MenuPill label={label} chosen={name} open={open} onPress={() => setOpen(true)} />
      <Sheet visible={open} title={label} onClose={() => setOpen(false)} closeLabel={t("common:close")}>
        <DateChoices
          date={choice.date}
          onChange={(date) => {
            choice.onChange(date);
            setOpen(false);
          }}
        />
      </Sheet>
    </>
  );
}

/** Mounted with the sheet, so the calendar opens at the chosen day each time. */
function DateChoices({ date, onChange }: DateProps) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const [now] = useState(() => new Date());
  const first = today(now);
  const days = date && daysOf(date, now);
  const day = days && days.from === days.to ? days.from : "";
  const [month, setMonth] = useState(() => monthOf(day || first));
  return (
    <View style={{ gap: space.md }}>
      <Row accessibilityRole="radiogroup" accessibilityLabel={t("explore:date.label")}>
        <Chip label={t("explore:date.any")} selected={date === null} onPress={() => onChange(null)} />
        {DATE_PRESETS.map((preset) => (
          <Chip key={preset} label={t(`explore:when.${preset}`)} selected={date === preset} onPress={() => onChange(preset)} />
        ))}
      </Row>
      <AppText variant="label">{t("explore:date.pick")}</AppText>
      <MonthGrid label={t("explore:date.pick")} month={month} onMonth={setMonth} selected={day} min={first} today={first} onSelect={(next) => onChange(choiceOf(next, now))} />
    </View>
  );
}
