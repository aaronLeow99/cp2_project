import ChevronLeft from "lucide-react-native/icons/chevron-left";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { createElement, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { useTheme } from "../l0-foundations";
import { AppText, IconButton } from "../l1-controls";
import { calendarDayFormatter } from "../lib/calendar-day";
import { useAppTranslation, useLocale } from "../lib/i18n";
import { addMonths, monthOf, monthWeeks } from "../lib/month-grid";

/** A Monday, for the names of the weekdays. */
const MONDAY = Date.UTC(2024, 0, 1);
const WEEKDAYS = Array.from({ length: 7 }, (_, day) => new Date(MONDAY + day * 86_400_000).toISOString().slice(0, 10));

type CellProps = {
  text: string;
  label: string;
  selected: boolean;
  disabled?: boolean;
  /** Drawn with a ring, such as today. */
  ringed?: boolean;
  /** Small marks under the text; the label says them in words. */
  marks?: ReactNode;
  onPress: () => void;
};

/** One round choice in a grid: a day, an hour or a minute. */
export function GridCell({ text, label, selected, disabled = false, ringed = false, marks, onPress }: CellProps) {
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
        borderWidth: ringed ? 1 : 0,
        borderColor: colors.input,
        opacity: disabled ? 0.38 : 1,
        backgroundColor: selected ? colors.primary : pressed ? colors.primarySoft : "transparent",
      })}
    >
      <AppText maxFontSizeMultiplier={1.3} style={{ color: selected ? colors.primaryFg : colors.text, fontFamily: selected ? fonts.semibold : fonts.regular, fontVariant: ["tabular-nums"] }}>
        {text}
      </AppText>
      {marks !== undefined && <View style={{ position: "absolute", bottom: 5, flexDirection: "row", gap: 2 }}>{marks}</View>}
    </Pressable>
  );
}

type Props = {
  /** What a day is chosen for. */
  label: string;
  /** "2026-12" */
  month: string;
  onMonth: (month: string) => void;
  /** "2026-12-24", or "" for none. */
  selected: string;
  onSelect: (day: string) => void;
  min?: string;
  max?: string;
  today?: string;
  /** Words added to a day's accessible name. */
  describe?: (day: string) => string | undefined;
  marks?: (day: string, selected: boolean) => ReactNode;
};

/** One month, Monday first, with arrows to the months beside it. Days outside `min` and `max` are disabled. */
export function MonthGrid({ label, month, onMonth, selected, onSelect, min, max, today, describe, marks }: Props) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, space } = useTheme();
  const full = calendarDayFormatter(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const weekday = calendarDayFormatter(locale, { weekday: "narrow" });
  const arrow = (icon: typeof ChevronLeft, name: string, by: number, disabled: boolean) => (
    <IconButton accessibilityLabel={name} disabled={disabled} onPress={() => onMonth(addMonths(month, by))}>
      {createElement(icon, { size: 24, strokeWidth: 1.75, color: colors.text })}
    </IconButton>
  );
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        {arrow(ChevronLeft, t("app:date.previousMonth"), -1, min !== undefined && month <= monthOf(min))}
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
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ gap: space.xs }}>
        {monthWeeks(month).map((week, index) => (
          <View key={index} style={{ flexDirection: "row" }}>
            {week.map((day, position) => (
              <View key={position} style={{ flex: 1 }}>
                {day && (
                  <GridCell
                    text={String(Number(day.slice(8)))}
                    label={[full(day), describe?.(day)].filter(Boolean).join(", ")}
                    selected={day === selected}
                    ringed={day === today}
                    marks={marks?.(day, day === selected)}
                    disabled={(min !== undefined && day < min) || (max !== undefined && day > max)}
                    onPress={() => onSelect(day)}
                  />
                )}
              </View>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}
