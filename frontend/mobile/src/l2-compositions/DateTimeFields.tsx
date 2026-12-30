// Date and time fields. React Native has no picker of its own, so each one opens a sheet: a month
// grid, or the hours and minutes. Values are the web's input values ("2026-12-24", "19:30"), in the
// venue's time.
import { formatTime, fromLocalInput } from "@gatherx/i18n/time";
import { useState } from "react";
import { View } from "react-native";

import { useTheme } from "../l0-foundations";
import { AppText } from "../l1-controls";
import { calendarDayFormatter } from "../lib/calendar-day";
import { useAppTranslation, useLocale } from "../lib/i18n";
import { minuteChoices, monthOf } from "../lib/month-grid";
import { GridCell, MonthGrid } from "./MonthGrid";
import { PickerField, type PickerFieldProps } from "./PickerField";
import { Sheet } from "./Sheet";

type Props = Pick<PickerFieldProps, "label" | "placeholder" | "disabled" | "hint" | "error"> & {
  value: string;
  onChange: (value: string) => void;
};

const HOURS = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, "0"));

/** A calendar day, not before `min` or after `max`. Choosing one closes the sheet. `startOpen`: the press that showed this field also asks for the calendar. */
export function DateField({ value, onChange, min, max, startOpen = false, ...field }: Props & { min: string; max?: string; startOpen?: boolean }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const [open, setOpen] = useState(startOpen);
  const [month, setMonth] = useState(() => monthOf(value || min));
  const full = calendarDayFormatter(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return (
    <View style={{ flexGrow: 1, flexBasis: 120 }}>
      <PickerField
        {...field}
        text={value ? full(value) : null}
        open={open}
        onPress={() => {
          setMonth(monthOf(value || min));
          setOpen(true);
        }}
      />
      <Sheet visible={open} title={field.label} onClose={() => setOpen(false)} closeLabel={t("common:close")}>
        <MonthGrid
          label={field.label}
          month={month}
          onMonth={setMonth}
          selected={value}
          min={min}
          max={max}
          onSelect={(day) => {
            onChange(day);
            setOpen(false);
          }}
        />
      </Sheet>
    </View>
  );
}

/** A time of day. The hour is enough: the minutes start at 00. */
export function TimeField({ value, onChange, ...field }: Props) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { space } = useTheme();
  const [open, setOpen] = useState(false);
  const [hour, minute] = value ? value.split(":") : ["", ""];
  const instant = value ? fromLocalInput(`2024-01-01T${value}`) : null;
  const text = instant ? formatTime(instant, locale) : null;
  const grid = (label: string, choices: string[], chosen: string, choose: (choice: string) => void, disabled = false) => (
    <View style={{ gap: space.xs }}>
      <AppText variant="label">{label}</AppText>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {choices.map((choice) => (
          <View key={choice} style={{ width: `${100 / 6}%` }}>
            <GridCell text={choice} label={`${label} ${choice}`} selected={choice === chosen} disabled={disabled} onPress={() => choose(choice)} />
          </View>
        ))}
      </View>
    </View>
  );
  return (
    <View style={{ flexGrow: 1, flexBasis: 120 }}>
      <PickerField {...field} text={text} open={open} onPress={() => setOpen(true)} />
      <Sheet visible={open} title={text ? `${field.label}: ${text}` : field.label} onClose={() => setOpen(false)} closeLabel={t("common:close")}>
        {grid(t("app:date.hour"), HOURS, hour, (next) => onChange(`${next}:${minute || "00"}`))}
        {grid(t("app:date.minute"), minuteChoices(value), minute, (next) => onChange(`${hour}:${next}`), hour === "")}
      </Sheet>
    </View>
  );
}
