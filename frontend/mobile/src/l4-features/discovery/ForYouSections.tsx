// The pieces of Home, after the web's ForYouRoute: the category sections of the browse region, each with
// "See all", and "Your next games". A category section is one row you swipe sideways, so the
// sections stay short on a phone.
import { formatBadge, formatTime } from "@gatherx/i18n/time";
import { router } from "expo-router";
import { ScrollView, View } from "react-native";

import { useAppTranslation, useLocale } from "../../lib/i18n";
import { useTheme } from "../../l0-foundations";
import { AppText, Button, PressableScale } from "../../l1-controls";
import { ErrorState } from "../../l2-compositions";
import { useCategories } from "../onboarding/mobile";
import { ActivityPicture } from "../photo/ActivityPicture";
import type { PersonalRsvp } from "../rsvp/api";
import { openedFrom } from "../rsvp/attribution";
import { ActivityCard, ActivityCardSkeleton, useCategoryName, type CardCategory } from "../../l3-components/ActivityCard";
import type { Activity } from "./api";
import { openActivitySheet } from "./activity-sheet";
import { useExploreFilters } from "./browse-store";
import { useActivityAreaNames, useHomeSections, useUpcomingRsvps } from "./mobile";
import { openActivity } from "./open-activity";

/** The web's section size. */
export const SECTION_SIZE = 6;
const CARD_WIDTH = 220;
const NEXT_GAMES = 3;

type Category = CardCategory & { id: string };

/** One category's next activities, as a row to swipe, and "See all", which opens it in Explore. */
function CategorySection({ category, items }: { category: Category; items: Activity[] }) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const areas = useActivityAreaNames();
  const title = useCategoryName()(category);
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
        <AppText variant="heading" style={{ flexShrink: 1 }}>{title}</AppText>
        <Button
          variant="link"
          accessibilityRole="link"
          label={t("home:seeAll")}
          accessibilityLabel={t("home:seeAllIn", { category: title })}
          onPress={() => {
            useExploreFilters.getState().showCategory(category.code);
            router.navigate("/explore");
          }}
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.lg }} contentContainerStyle={{ gap: space.md, paddingHorizontal: space.lg, paddingVertical: 2 }}>
        {items.map((activity) => (
          <View key={activity.id} style={{ width: CARD_WIDTH }}>
            <ActivityCard
              activity={activity}
              category={category}
              picture={<ActivityPicture activity={activity} icon={category.icon} />}
              areaName={areas.get(activity.venue.area_id)}
              onOpen={() => openActivitySheet(activity, openedFrom("for_you"))}
            />
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

/** One section per category that has an upcoming activity in the browse region, in the server's order. */
export function CategorySections() {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const sections = useHomeSections(SECTION_SIZE);
  const categories = useCategories();
  const failed = [sections, categories].filter(({ isError, data }) => isError && !data);
  if (failed.length > 0)
    return (
      <ErrorState
        message={t("errors:home.listFailed")}
        retryLabel={t("common:retry")}
        busy={failed.some(({ isFetching }) => isFetching)}
        onRetry={() => failed.forEach((query) => void query.refetch())}
      />
    );
  if (!sections.data || !categories.data)
    return (
      <View style={{ flexDirection: "row", gap: space.md }}>
        {[0, 1].map((key) => (
          <View key={key} style={{ width: CARD_WIDTH }}>
            <ActivityCardSkeleton />
          </View>
        ))}
      </View>
    );
  const byId = new Map(categories.data.map((category) => [category.id, category]));
  return (
    <>
      {sections.data.flatMap(({ category_id: id, items }) => {
        const category = byId.get(id);
        return category && items.length > 0 ? [<CategorySection key={id} category={category} items={items} />] : [];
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
