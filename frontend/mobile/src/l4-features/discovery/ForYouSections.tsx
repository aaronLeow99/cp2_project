// The pieces of Home (A1.03), after the web's ForYouRoute: a titled section, the category sections
// with "See all", and "Your next games". A category section is one row you swipe sideways, so the
// sections stay short on a phone.
import { formatBadge, formatTime } from "@gatherx/i18n/time";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";

import { useAppTranslation, useLocale } from "../../lib/i18n";
import { useTheme } from "../../l0-foundations";
import { AppText, Button, PressableScale, Skeleton } from "../../l1-controls";
import { EmptyState, ErrorState } from "../../l2-compositions";
import { useCategories } from "../onboarding/mobile";
import type { PersonalRsvp } from "../rsvp/api";
import { openedFrom } from "../rsvp/attribution";
import { ActivityCard, ActivityCardSkeleton, useCategoryName } from "../../l3-components/ActivityCard";
import { useExploreFilters } from "./browse-store";
import { useActivities, useActivityAreaNames, useCategoryPrefs, useUpcomingRsvps } from "./mobile";
import { openActivity } from "./open-activity";

/** The web's section size. */
const SECTION_SIZE = 6;
const CARD_WIDTH = 220;
const NEXT_GAMES = 3;

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const { space } = useTheme();
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
        <AppText variant="heading" style={{ flexShrink: 1 }}>{title}</AppText>
        {action}
      </View>
      {children}
    </View>
  );
}

function useCategoryLookup() {
  const categories = useCategories();
  const byId = new Map((categories.data ?? []).map((category) => [category.id, category]));
  return { byId, name: useCategoryName() };
}

function CategorySection({ category, areaId }: { category: { id: string; code: string; name: string }; areaId: string | undefined }) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const { byId, name } = useCategoryLookup();
  const areas = useActivityAreaNames();
  const list = useActivities({ category_id: category.id, area_id: areaId }, SECTION_SIZE);
  const title = name(category);
  let body: ReactNode;
  if (list.isPending)
    body = (
      <View style={{ flexDirection: "row", gap: space.md }}>
        {[0, 1].map((key) => (
          <View key={key} style={{ width: CARD_WIDTH }}>
            <ActivityCardSkeleton />
          </View>
        ))}
      </View>
    );
  else if (list.isError)
    body = <ErrorState message={t("errors:home.listFailed")} retryLabel={t("common:retry")} busy={list.isFetching} onRetry={() => void list.refetch()} />;
  else if (list.data.items.length === 0) body = <EmptyState message={t("home:sectionEmpty")} />;
  else
    body = (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.lg }} contentContainerStyle={{ gap: space.md, paddingHorizontal: space.lg, paddingVertical: 2 }}>
        {list.data.items.map((activity) => (
          <View key={activity.id} style={{ width: CARD_WIDTH }}>
            <ActivityCard
              activity={activity}
              category={byId.get(activity.category_id)}
              areaName={areas.get(activity.venue.area_id)}
              onOpen={() => openActivity(activity.id, openedFrom("for_you"))}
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
  if (prefs.isPending) return <Skeleton style={{ height: 240 }} />;
  if (prefs.isError)
    return <ErrorState message={t("errors:home.listFailed")} retryLabel={t("common:retry")} busy={prefs.isFetching} onRetry={() => void prefs.refetch()} />;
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

function NextGame({ rsvp }: { rsvp: PersonalRsvp }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, fonts, radius, space } = useTheme();
  const badge = formatBadge(rsvp.activity_starts_at, locale);
  const status = Object.hasOwn(STATUS_KEYS, rsvp.status) ? t(STATUS_KEYS[rsvp.status as keyof typeof STATUS_KEYS]) : null;
  return (
    <PressableScale
      radius={radius.sm}
      accessibilityRole="link"
      onPress={() => openActivity(rsvp.activity_id, openedFrom("other"))}
      style={{ flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 56, padding: space.xs }}
    >
      <View style={{ minWidth: 48, minHeight: 48, borderRadius: radius.sm, backgroundColor: colors.surfaceMuted, alignItems: "center", justifyContent: "center" }}>
        <AppText variant="small" style={{ fontFamily: fonts.semibold, color: colors.text }}>{badge.month}</AppText>
        <AppText variant="card" style={{ lineHeight: 20 }}>{badge.day}</AppText>
      </View>
      <View style={{ flex: 1 }}>
        <AppText variant="card" numberOfLines={1}>{rsvp.activity_title}</AppText>
        <AppText variant="muted">
          {formatTime(rsvp.activity_starts_at, locale)}
          {status ? ` · ${status}` : ""}
        </AppText>
      </View>
    </PressableScale>
  );
}

/** "Your next games": the next three active RSVPs. Nothing at all without one. */
export function NextGames() {
  const { t } = useAppTranslation();
  const { colors, radius, space } = useTheme();
  const next = useUpcomingRsvps(NEXT_GAMES);
  if (next.isPending || (next.isSuccess && next.data.length === 0)) return null;
  return (
    <View style={{ gap: space.sm, padding: space.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
        <AppText variant="card" accessibilityRole="header" style={{ flexShrink: 1 }}>{t("home:next.title")}</AppText>
        <Button
          variant="link"
          accessibilityRole="link"
          label={t("home:seeAll")}
          accessibilityLabel={t("activity:rsvp.mine")}
          onPress={() => router.push("/my-rsvps")}
        />
      </View>
      {next.isError ? (
        <ErrorState message={t("errors:home.nextFailed")} retryLabel={t("common:retry")} busy={next.isFetching} onRetry={() => void next.refetch()} />
      ) : (
        next.data.map((rsvp) => <NextGame key={rsvp.id} rsvp={rsvp} />)
      )}
    </View>
  );
}
