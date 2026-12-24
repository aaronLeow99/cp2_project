// Calendar (A1.07), after the web's CalendarRoute and LAYOUT: the month at the top, and below it what
// is on the chosen day. Each entry says its status in words as well as with its mark.
import { formatTimeRange, toLocalInput } from "@gatherx/i18n/time";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button, Card, PressableScale, Skeleton } from "../../l1-controls";
import { EmptyState, ErrorState, MonthGrid, Screen } from "../../l2-compositions";
import { useCalendar } from "../../l4-features/calendar/api";
import { byDay, type CalendarEvent, type CalendarStatus } from "../../l4-features/calendar/events";
import { EventSheet } from "../../l4-features/calendar/EventSheet";
import { calendarDayFormatter } from "../../lib/calendar-day";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import { monthOf } from "../../lib/month-grid";
import { useNow } from "../../lib/use-now";

const DOTS = 3;

/** Hosting is a square, a place is a full dot, waiting is an empty one. */
function Mark({ status, size, color }: { status: CalendarStatus; size: number; color: string }) {
  const full = status === "hosting" || status === "confirmed";
  return <View style={{ width: size, height: size, borderRadius: status === "hosting" ? 1 : size / 2, borderWidth: 1, borderColor: color, backgroundColor: full ? color : "transparent" }} />;
}

export default function CalendarScreen() {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, radius, space } = useTheme();
  const today = toLocalInput(new Date(useNow(60_000))).slice(0, 10);
  const [day, setDay] = useState(today);
  const [month, setMonth] = useState(monthOf(today));
  const [opened, setOpened] = useState<{ event: CalendarEvent; visible: boolean } | null>(null);
  const [pulled, setPulled] = useState(false);
  const calendar = useCalendar(month);
  if (pulled && !calendar.isRefetching) setPulled(false);
  const days = useMemo(() => byDay(calendar.data ?? []), [calendar.data]);
  const agenda = days.get(day) ?? [];

  const show = (next: string) => {
    setDay(next);
    setMonth(monthOf(next));
  };
  return (
    <Screen
      edges={["left", "right", "bottom"]}
      refreshing={pulled}
      onRefresh={() => {
        setPulled(true);
        void calendar.refetch();
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
        <AppText variant="muted" style={{ flexShrink: 1 }}>{t("calendar:timeZone")}</AppText>
        <Button variant="outline" label={t("calendar:today")} onPress={() => show(today)} />
      </View>
      <Card>
        <MonthGrid
          label={t("nav:calendar")}
          month={month}
          onMonth={(next) => {
            setMonth(next);
            setDay(next === monthOf(today) ? today : `${next}-01`);
          }}
          selected={day}
          onSelect={setDay}
          today={today}
          describe={(value) => days.get(value)?.map(({ title }) => title).join(", ")}
          marks={(value, selected) =>
            days.get(value)?.slice(0, DOTS).map((event) => <Mark key={event.id} status={event.status} size={5} color={selected ? colors.primaryFg : colors.text} />)
          }
        />
      </Card>
      <AppText variant="heading">{calendarDayFormatter(locale, { weekday: "long", day: "numeric", month: "long" })(day)}</AppText>
      {calendar.isPending && <Skeleton style={{ height: 72, borderRadius: radius.lg }} />}
      {calendar.isError && !calendar.data && (
        <ErrorState message={t("calendar:loadFailed")} retryLabel={t("common:retry")} busy={calendar.isFetching} onRetry={() => void calendar.refetch()} />
      )}
      {calendar.data && agenda.length === 0 && (
        <EmptyState message={t("calendar:empty")}>
          <Button variant="outline" accessibilityRole="link" label={t("nav:explore")} onPress={() => router.navigate("/explore")} />
        </EmptyState>
      )}
      {agenda.map((event) => (
        <PressableScale
          key={event.id}
          radius={radius.lg}
          accessibilityRole="button"
          onPress={() => setOpened({ event, visible: true })}
          style={{ minHeight: 64, flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}
        >
          <Mark status={event.status} size={10} color={colors.text} />
          <View style={{ flex: 1 }}>
            <AppText variant="card">{event.title}</AppText>
            <AppText variant="muted">{`${formatTimeRange(event.start, event.end, locale)} · ${t(`calendar:status.${event.status}`)}`}</AppText>
          </View>
        </PressableScale>
      ))}
      {opened && <EventSheet key={opened.event.id} event={opened.event} visible={opened.visible} onClose={() => setOpened({ ...opened, visible: false })} />}
    </Screen>
  );
}
