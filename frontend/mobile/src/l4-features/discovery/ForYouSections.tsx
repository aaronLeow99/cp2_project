// The pieces of the For You tab (A1.03a), after the web's ForYouRoute: a titled section, the
// pinned-category sections with "See all", and "Your next games". The app shows a section's four
// cards in a row you swipe sideways (the web's two-column grid does not fit a phone).
import { formatBadge, formatTime } from "@gatherx/i18n/time";
import { isCategoryCode, matchLocale } from "@gatherx/i18n/metadata";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { useAppTranslation } from "../../lib/i18n";
import { useTheme } from "../../l0-foundations";
import { AppText, Button, Loading } from "../../l1-controls";
import { Notice } from "../../l2-compositions";
import { useCategories } from "../onboarding/mobile";
import type { UpcomingRsvp } from "../rsvp/api";
import { ActivityCard } from "../../l3-components/ActivityCard";
import { openActivity } from "./BrowseList";
import { useExploreFilters } from "./browse-store";
import { useActivities, useActivityAreaNames, useCategoryPrefs, useUpcomingRsvps } from "./mobile";

export const SECTION_SIZE = 4;
const NEXT_GAMES = 3;

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const { space } = useTheme();
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
        <AppText variant="heading" accessibilityRole="header" style={{ flexShrink: 1 }}>{title}</AppText>
        {action}
      </View>
      {children}
    </View>
  );
}

export function Failed({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  return (
    <View style={{ gap: space.sm, alignItems: "flex-start" }}>
      <Notice tone="error" message={message} />
      <Button label={t("common:retry")} onPress={onRetry} />
    </View>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  const { colors, radius, space } = useTheme();
  return (
    <View
      style={{
        gap: space.md,
        alignItems: "center",
        padding: space.xl,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceMuted,
      }}
    >
      {children}
    </View>
  );
}

function useCategoryLookup() {
  const { t } = useAppTranslation();
  const categories = useCategories();
  const byId = new Map((categories.data ?? []).map((category) => [category.id, category]));
  const name = (category: { code: string; name: string }) => (isCategoryCode(category.code) ? t(`categories:${category.code}`) : category.name);
  return { byId, name };
}

function CategorySection({ category, areaId }: { category: { id: string; code: string; name: string }; areaId: string | undefined }) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const { byId, name } = useCategoryLookup();
  const areas = useActivityAreaNames();
  const list = useActivities({ category_id: category.id, area_id: areaId }, SECTION_SIZE);
  const title = name(category);
  let body: ReactNode;
  if (list.isPending) body = <Loading label={t("explore:loading")} />;
  else if (list.isError) body = <Failed message={t("errors:home.listFailed")} onRetry={() => void list.refetch()} />;
  else if (list.data.items.length === 0)
    body = (
      <Empty>
        <AppText variant="muted" style={{ textAlign: "center" }}>{t("home:sectionEmpty")}</AppText>
      </Empty>
    );
  else
    body = (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.md }}>
        {list.data.items.map((activity) => (
          <View key={activity.id} style={{ width: 280 }}>
            <ActivityCard
              activity={activity}
              category={byId.get(activity.category_id)}
              areaName={areas.get(activity.venue.area_id)}
              onOpen={() => openActivity(activity.id)}
            />
          </View>
        ))}
      </ScrollView>
    );
  return (
    <Section
      title={title}
      action={
        <Button
          variant="link"
          accessibilityRole="link"
          label={t("home:seeAll")}
          accessibilityLabel={t("home:seeAllIn", { category: title })}
          onPress={() => {
            useExploreFilters.getState().setCat(category.code);
            router.navigate("/explore");
          }}
        />
      }
    >
      {body}
    </Section>
  );
}

/** One section per pinned category (the saved pins, or the default from interests). */
export function PinnedSections({ areaId }: { areaId: string | undefined }) {
  const { t } = useAppTranslation();
  const prefs = useCategoryPrefs();
  const { byId } = useCategoryLookup();
  if (prefs.isPending) return <Loading label={t("explore:loading")} />;
  if (prefs.isError) return <Failed message={t("errors:home.listFailed")} onRetry={() => void prefs.refetch()} />;
  return (
    <>
      {prefs.data.category_ids.flatMap((id) => {
        const category = byId.get(id);
        return category ? [<CategorySection key={id} category={category} areaId={areaId} />] : [];
      })}
    </>
  );
}

const STATUS_KEYS = {
  confirmed: "home:nextStatus.confirmed",
  offered: "home:nextStatus.offered",
  waitlisted: "home:nextStatus.waitlisted",
} as const;

function NextGame({ rsvp }: { rsvp: UpcomingRsvp }) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const { colors, fonts, radius, space } = useTheme();
  const badge = formatBadge(rsvp.activity_starts_at, locale);
  const status = Object.hasOwn(STATUS_KEYS, rsvp.status) ? t(STATUS_KEYS[rsvp.status as keyof typeof STATUS_KEYS]) : null;
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => openActivity(rsvp.activity_id)}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 56, opacity: pressed ? 0.85 : 1 })}
    >
      <View style={{ width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.surfaceMuted, alignItems: "center", justifyContent: "center" }}>
        <AppText style={{ fontFamily: fonts.semibold, fontSize: 10, textTransform: "uppercase", color: colors.textMuted }}>{badge.month}</AppText>
        <AppText style={{ fontFamily: fonts.display, fontSize: 17, lineHeight: 20 }}>{badge.day}</AppText>
      </View>
      <View style={{ flex: 1 }}>
        <AppText numberOfLines={1} style={{ fontFamily: fonts.semibold }}>{rsvp.activity_title}</AppText>
        <AppText variant="muted">
          {formatTime(rsvp.activity_starts_at, locale)}
          {status ? ` · ${status}` : ""}
        </AppText>
      </View>
    </Pressable>
  );
}

/** "Your next games": the next three active RSVPs. */
export function NextGames() {
  const { t } = useAppTranslation();
  const { colors, radius, space } = useTheme();
  const next = useUpcomingRsvps(NEXT_GAMES);
  let body: ReactNode;
  if (next.isPending) body = <Loading label={t("explore:loading")} />;
  else if (next.isError) body = <Failed message={t("errors:home.nextFailed")} onRetry={() => void next.refetch()} />;
  else if (next.data.length === 0) body = <AppText variant="muted">{t("home:next.empty")}</AppText>;
  else body = <View style={{ gap: space.xs }}>{next.data.map((rsvp) => <NextGame key={rsvp.id} rsvp={rsvp} />)}</View>;
  return (
    <View style={{ gap: space.md, padding: space.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
      <AppText variant="heading" accessibilityRole="header">{t("home:next.title")}</AppText>
      {body}
    </View>
  );
}

