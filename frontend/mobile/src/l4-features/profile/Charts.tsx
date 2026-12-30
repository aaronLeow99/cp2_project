// The profile's charts (A1.07), after the web's ProfileCharts: attendance over 20 weeks, and by
// category. Every number is also there as text, so the drawings are hidden from TalkBack. Only
// attendance the host confirmed counts; the rate is served to the owner alone (INV-13).
import { isCategoryCode } from "@gatherx/i18n/metadata";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import ChevronUp from "lucide-react-native/icons/chevron-up";
import { createElement, Fragment, useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import Svg, { Circle, Line, Polygon, Rect, Text as SvgText } from "react-native-svg";

import { useTheme, type Theme } from "../../l0-foundations";
import { categoryIcon } from "../../l0-foundations/category-visual";
import { AppText, Card, Skeleton } from "../../l1-controls";
import { ErrorState } from "../../l2-compositions";
import { calendarDayFormatter } from "../../lib/calendar-day";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import { addDays } from "../discovery/explore-filters";
import { useCategories } from "../onboarding/mobile";
import type { ProfileStats } from "./api";
import { attendanceDays, heatSlot, radarPoint, radarScale, WEEKS } from "./stats";

const heat = ({ colors }: Theme) => [colors.heat0, colors.heat1, colors.heat2, colors.heat3, colors.heat4];
const Hidden = ({ children }: { children: ReactNode }) => (
  <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{children}</View>
);

const CELL = 15;
const LEFT = 45;
const TOP = 23;

function Heatmap({ heatmap }: { heatmap: ProfileStats["heatmap"] }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const theme = useTheme();
  const { colors, fonts, space } = theme;
  const [open, setOpen] = useState(false);
  const days = attendanceDays(heatmap, new Date());
  const attended = days.filter(({ count }) => count > 0).reverse();
  const total = attended.reduce((sum, { count }) => sum + count, 0);
  const weekday = calendarDayFormatter(locale, { weekday: "short" });
  const month = calendarDayFormatter(locale, { month: "short" });
  const date = calendarDayFormatter(locale, { dateStyle: "medium" });
  const fills = heat(theme);
  const legend = [t("profile:chart.zero"), t("profile:chart.one"), t("profile:chart.two"), t("profile:chart.three"), t("profile:chart.fourPlus")];
  const label = { fill: colors.textMuted, fontSize: 10, fontFamily: fonts.regular };
  const width = LEFT + (WEEKS + 1) * CELL + 9;
  return (
    <Card>
      <AppText variant="card" accessibilityRole="header">{t("profile:chart.heatmap")}</AppText>
      <AppText variant="muted">{t("profile:chart.period", { count: total })}</AppText>
      <Hidden>
        <Svg viewBox={`0 0 ${width} 132`} style={{ width: "100%", aspectRatio: width / 132 }}>
          {[0, 2, 4, 6].map((row) => (
            <SvgText key={row} x={0} y={TOP + 10 + row * CELL} {...label}>{weekday(addDays("2024-01-01", row))}</SvgText>
          ))}
          {days.map(({ day, count }, index) => {
            const { column, row } = heatSlot(days[0].day, index);
            return (
              <Fragment key={day}>
                {day.endsWith("-01") && <SvgText x={LEFT + column * CELL} y={12} {...label}>{month(day)}</SvgText>}
                <Rect x={LEFT + column * CELL} y={TOP + row * CELL} width={11} height={11} rx={2} fill={fills[Math.min(count, 4)]} />
              </Fragment>
            );
          })}
        </Svg>
      </Hidden>
      <View accessible accessibilityLabel={`${t("profile:chart.legend")}: ${legend.join(", ")}`} style={{ flexDirection: "row", flexWrap: "wrap", gap: space.md }}>
        {legend.map((text, index) => (
          <View key={text} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <View style={{ width: 12, height: 12, borderRadius: 2, backgroundColor: fills[index] }} />
            <AppText variant="small">{text}</AppText>
          </View>
        ))}
      </View>
      {attended.length > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen(!open)}
          style={{ minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: colors.border }}
        >
          <AppText variant="label">{t("profile:chart.days")}</AppText>
          {createElement(open ? ChevronUp : ChevronDown, { size: 20, strokeWidth: 1.75, color: colors.textMuted })}
        </Pressable>
      )}
      {open && attended.map(({ day, count }) => <AppText key={day} variant="muted">{t("profile:chart.dayCount", { date: date(day), count })}</AppText>)}
    </Card>
  );
}

const SIZE = 280;
const RADIUS = 96;
const ICON = 28;
const CENTRE = SIZE / 2;

function Radar({ counts }: { counts: ProfileStats["categories"] }) {
  const { t } = useAppTranslation();
  const { colors, fonts, radius, space } = useTheme();
  const categories = useCategories();
  // Every category is an axis, in the API's order.
  const axes = (categories.data ?? []).map(({ id, code, icon, name }) => ({
    id,
    icon,
    name: isCategoryCode(code) ? t(`categories:${code}`) : name,
    count: counts.reduce((sum, row) => sum + (row.category_id === id ? row.count : 0), 0),
  }));
  const scale = radarScale(axes.map(({ count }) => count));
  const at = (index: number, share: number) => {
    const { x, y } = radarPoint(index, axes.length, share);
    return { x: CENTRE + x * RADIUS, y: CENTRE + y * RADIUS };
  };
  const polygon = (share: (index: number) => number) => axes.map((_, index) => at(index, share(index))).map(({ x, y }) => `${x},${y}`).join(" ");
  const drawn = axes.some(({ count }) => count > 0);
  return (
    <Card>
      <AppText variant="card" accessibilityRole="header">{t("profile:chart.radar")}</AppText>
      <AppText variant="muted">{t("profile:chart.allTime")}</AppText>
      {categories.isPending && <Skeleton style={{ height: SIZE }} />}
      {categories.isError && !categories.data && (
        <ErrorState message={t("errors:categories.loadFailed")} retryLabel={t("common:retry")} busy={categories.isFetching} onRetry={() => void categories.refetch()} />
      )}
      {axes.length > 0 && (
        <>
          <Hidden>
            <View style={{ width: SIZE, height: SIZE, alignSelf: "center" }}>
              <Svg width={SIZE} height={SIZE}>
                {[0.25, 0.5, 0.75, 1].map((share) => <Polygon key={share} points={polygon(() => share)} fill="none" stroke={colors.border} />)}
                {axes.map(({ id }, index) => <Line key={id} x1={CENTRE} y1={CENTRE} x2={at(index, 1).x} y2={at(index, 1).y} stroke={colors.border} />)}
                {drawn && <Polygon points={polygon((index) => axes[index].count / scale)} fill={colors.violet} fillOpacity={0.2} stroke={colors.teal} strokeWidth={2} />}
                {drawn && axes.map(({ id, count }, index) => <Circle key={id} cx={at(index, count / scale).x} cy={at(index, count / scale).y} r={3} fill={colors.teal} />)}
              </Svg>
              {axes.map(({ id, icon }, index) => {
                const end = at(index, 1 + ICON / RADIUS);
                return (
                  <View key={id} style={{ position: "absolute", left: end.x - ICON / 2, top: end.y - ICON / 2 }}>
                    {createElement(categoryIcon(icon), { size: ICON, color: colors.textMuted })}
                  </View>
                );
              })}
            </View>
          </Hidden>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            {axes.map(({ id, icon, name, count }) => (
              <View
                key={id}
                accessible
                accessibilityLabel={`${name}: ${count}`}
                style={{ flexGrow: 1, flexBasis: "45%", flexDirection: "row", alignItems: "center", gap: space.sm, padding: space.sm, borderRadius: radius.xs, backgroundColor: colors.surfaceMuted }}
              >
                {createElement(categoryIcon(icon), { size: 20, color: colors.textMuted })}
                <AppText variant="muted" style={{ flex: 1, color: colors.text }}>{name}</AppText>
                <AppText variant="muted" style={{ color: colors.text, fontFamily: fonts.semibold }}>{count}</AppText>
              </View>
            ))}
          </View>
        </>
      )}
    </Card>
  );
}

export function Charts({ stats, own }: { stats: ProfileStats; own: boolean }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { space } = useTheme();
  const rate = stats.show_up_rate;
  return (
    <View style={{ gap: space.lg }}>
      {own && (
        <Card>
          <AppText variant="card" accessibilityRole="header">{t("profile:attendanceRate.title")}</AppText>
          {rate ? (
            <AppText variant="heading" accessibilityRole="text">{new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(rate.rate)}</AppText>
          ) : (
            <AppText variant="muted">{t("profile:attendanceRate.insufficient")}</AppText>
          )}
          <AppText variant="muted">{t("profile:attendanceRate.use")}</AppText>
        </Card>
      )}
      <Heatmap heatmap={stats.heatmap} />
      <Radar counts={stats.categories} />
      {/* The radar counts all time: nothing there means nothing anywhere. */}
      {stats.categories.every(({ count }) => count === 0) && <AppText variant="label">{t(own ? "profile:chart.empty" : "profile:chart.emptyOther")}</AppText>}
      <AppText variant="muted">{t("profile:chart.note")}</AppText>
    </View>
  );
}
