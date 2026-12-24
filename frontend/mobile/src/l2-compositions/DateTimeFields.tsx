// Date and time fields. React Native has no picker of its own, so each one opens a sheet: a month
// grid, or the hours and minutes. Values are the web's input values ("2026-12-24", "19:30"), in the
// venue's time.
import { calendarDayFormatter, formatTime, fromLocalInput } from "@gatherx/i18n/time";
import ChevronLeft from "lucide-react-native/icons/chevron-left";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { createElement, useState } from "react";
import { Pressable, View } from "react-native";

import { useTheme } from "../l0-foundations";
import { AppText, IconButton } from "../l1-controls";
import { useAppTranslation, useLocale } from "../lib/i18n";
import { addMonths, minuteChoices, monthOf, monthWeeks } from "../lib/month-grid";
import { PickerField, type PickerFieldProps } from "./PickerField";
import { Sheet } from "./Sheet";

type Props = Pick<PickerFieldProps, "label" | "placeholder" | "disabled" | "hint" | "error"> & {
  value: string;
  onChange: (value: string) => void;
};

const HOURS = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, "0"));
/** A Monday, for the names of the weekdays. */
const MONDAY = Date.UTC(2024, 0, 1);
const WEEKDAYS = Array.from({ length: 7 }, (_, day) => new Date(MONDAY + day * 86_400_000).toISOString().slice(0, 10));

function Cell({ text, label, selected, disabled = false, onPress }: { text: string; label: string; selected: boolean; disabled?: boolean; onPress: () => void }) {
  const { colors, fonts } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        height: 48,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 24,
        opacity: disabled ? 0.38 : 1,
        backgroundColor: selected ? colors.primary : pressed ? colors.primarySoft : "transparent",
      })}
    >
      <AppText maxFontSizeMultiplier={1.3} style={{ color: selected ? colors.primaryFg : colors.text, fontFamily: selected ? fonts.semibold : fonts.regular, fontVariant: ["tabular-nums"] }}>
        {text}
      </AppText>
    </Pressable>
  );
}

/** A calendar day, not before `min` or after `max`. Choosing one closes the sheet. */
export function DateField({ value, onChange, min, max, ...field }: Props & { min: string; max?: string }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, space } = useTheme();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => monthOf(value || min));
  const full = calendarDayFormatter(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const weekday = calendarDayFormatter(locale, { weekday: "narrow" });
  const arrow = (icon: typeof ChevronLeft, label: string, by: number, disabled: boolean) => (
    <IconButton accessibilityLabel={label} disabled={disabled} onPress={() => setMonth(addMonths(month, by))}>
      {createElement(icon, { size: 24, strokeWidth: 1.75, color: colors.text })}
    </IconButton>
  );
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
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          {arrow(ChevronLeft, t("app:date.previousMonth"), -1, month <= monthOf(min))}
          <AppText variant="card" accessibilityLiveRegion="polite" style={{ flex: 1, textAlign: "center" }}>
            {calendarDayFormatter(locale, { month: "long", year: "numeric" })(`${month}-01`)}
          </AppText>
          {arrow(ChevronRight, t("app:date.nextMonth"), 1, max !== undefined && month >= monthOf(max))}
        </View>
        <View importantForAccessibility="no-hide-descendants" style={{ flexDirection: "row" }}>
          {WEEKDAYS.map((day) => (
            <AppText key={day} variant="small" maxFontSizeMultiplier={1.3} style={{ flex: 1, textAlign: "center" }}>{weekday(day)}</AppText>
          ))}
        </View>
        <View accessibilityRole="radiogroup" accessibilityLabel={field.label} style={{ gap: space.xs }}>
          {monthWeeks(month).map((week, index) => (
            <View key={index} style={{ flexDirection: "row" }}>
              {week.map((day, position) => (
                <View key={position} style={{ flex: 1 }}>
                  {day && (
                    <Cell
                      text={String(Number(day.slice(8)))}
                      label={full(day)}
                      selected={day === value}
                      disabled={day < min || (max !== undefined && day > max)}
                      onPress={() => {
                        onChange(day);
                        setOpen(false);
                      }}
                    />
                  )}
                </View>
              ))}
            </View>
          ))}
        </View>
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
            <Cell text={choice} label={`${label} ${choice}`} selected={choice === chosen} disabled={disabled} onPress={() => choose(choice)} />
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
