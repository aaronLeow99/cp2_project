// ActivityCard (ui-spec 7.2), after the web's components/common/ActivityCard.tsx: a 16:9 picture with
// a 2 dp line in the level gold, then the info area with star dust in the same gold. The whole card
// is one link; its accessible name is its visible text, in reading order. Never the address, a
// participant or an avatar (INV-20).
import { formatPrice } from "@gatherx/i18n/format";
import { isCategoryCode } from "@gatherx/i18n/metadata";
import { formatDay, formatTime } from "@gatherx/i18n/time";
import { createElement, type ReactNode } from "react";
import { View } from "react-native";

import { useTheme } from "../l0-foundations";
import { categoryIcon } from "../l0-foundations/category-visual";
import { LEVELS } from "../l0-foundations/level-visual";
import { AppText, PressableScale, Skeleton } from "../l1-controls";
import { useAppTranslation, useLocale } from "../lib/i18n";
import type { Activity } from "../lib/models";
import { viewerOf } from "../lib/viewer";
import { StarDust } from "./ActivityStars";
import { LevelBadge } from "./LevelBadge";

export type CardCategory = { code: string; name: string; icon?: string };

/** A category's name in the UI language; the seeded name for a code this build does not know. */
export function useCategoryName(): (category: Pick<CardCategory, "code" | "name"> | undefined) => string {
  const { t } = useAppTranslation();
  return (category) => (category ? (isCategoryCode(category.code) ? t(`categories:${category.code}`) : category.name) : "");
}

type Props = {
  activity: Activity;
  category: CardCategory | undefined;
  /** The 16:9 top: the host's photo, or the star pattern. */
  picture: ReactNode;
  areaName?: string;
  /** Runs when the card is activated (For You records the click). */
  onOpen: () => void;
};

/** The seats as one line: "3/12 joined", or "Full · Waitlist 2". */
export function useSeats(activity: Activity): string {
  const { t } = useAppTranslation();
  return activity.confirmed_count >= activity.max_players
    ? `${t("home:card.full")} · ${t("home:card.waitlist", { count: activity.waitlist_count })}`
    : t("home:card.joined", { confirmed: activity.confirmed_count, max: activity.max_players });
}

export function ActivityCard({ activity, category, picture, areaName, onOpen }: Props) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, radius } = useTheme();
  const categoryName = useCategoryName()(category);
  const price = formatPrice(activity.fee_minor_units, activity.currency) ?? t("home:card.free");
  const seats = useSeats(activity);
  const role = viewerOf(activity).role.kind;

  return (
    <PressableScale
      aurora
      radius={radius.lg}
      accessibilityRole="link"
      onPress={onOpen}
      containerStyle={{ flex: 1 }}
      style={{ flex: 1, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}
    >
      <ActivityCardFace
        picture={picture}
        seed={activity.id}
        level={activity.level}
        icon={category?.icon}
        category={categoryName}
        when={`${formatDay(activity.starts_at, locale)} · ${formatTime(activity.starts_at, locale)}`}
        title={activity.title}
        place={[areaName, price].filter(Boolean).join(" · ")}
        seats={seats}
        tag={role === "host" ? t("home:card.hosting") : role === "member" ? t("home:card.member") : null}
      />
    </PressableScale>
  );
}

type FaceProps = {
  picture: ReactNode;
  /** Draws the star dust: the activity's id, or any text for one that does not exist yet. */
  seed: string;
  level: Activity["level"];
  icon: string | undefined;
  category: string;
  when: string;
  title: string;
  place: string;
  seats: string;
  /**
   * The viewer's own place. Beside the category, and under it where the card is narrow: on the picture it
   * could cover the category icon, whose place differs for every activity.
   */
  tag?: string | null;
};

/** What a card shows, without the link: also the preview before publishing. */
export function ActivityCardFace({ picture, seed, level, icon, category, when, title, place, seats, tag }: FaceProps) {
  const { colors, fonts, space } = useTheme();
  return (
    <>
      <View style={{ borderBottomWidth: 2, borderBottomColor: colors[LEVELS[level].gold] }}>{picture}</View>
      <View style={{ flex: 1, gap: space.sm, padding: space.md }}>
        <StarDust seed={seed} level={level} />
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: space.sm, rowGap: 6 }}>
          <View style={{ flexShrink: 1, flexDirection: "row", alignItems: "center", gap: space.sm }}>
            {createElement(categoryIcon(icon), { size: 20, color: colors.textMuted })}
            <AppText variant="small" style={{ flexShrink: 1, fontFamily: fonts.semibold }}>{category}</AppText>
          </View>
          {tag && (
            <View
              style={{
                paddingHorizontal: 10,
                paddingVertical: 2,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.surface,
              }}
            >
              <AppText variant="small" style={{ color: colors.text, fontFamily: fonts.semibold }}>{tag}</AppText>
            </View>
          )}
        </View>
        <View style={{ gap: space.xs }}>
          <AppText variant="muted">{when}</AppText>
          <AppText variant="card" accessibilityRole={undefined} numberOfLines={2}>{title}</AppText>
          <AppText variant="muted">{place}</AppText>
        </View>
        <View style={{ marginTop: "auto", paddingTop: space.xs, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.sm }}>
          <LevelBadge level={level} />
          <AppText variant="small" style={{ color: colors.text, fontFamily: fonts.semibold }}>{seats}</AppText>
        </View>
      </View>
    </>
  );
}

/** Loading placeholder with the card's shape. */
export function ActivityCardSkeleton() {
  const { colors, radius, space } = useTheme();
  return (
    <View style={{ flex: 1, overflow: "hidden", borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
      <Skeleton style={{ aspectRatio: 16 / 9, borderRadius: 0 }} />
      <View style={{ padding: space.md, gap: space.sm }}>
        <Skeleton style={{ height: 20, width: "50%" }} />
        <Skeleton style={{ height: 18, width: "70%" }} />
        <Skeleton style={{ height: 44 }} />
        <Skeleton style={{ height: 24, width: "60%", borderRadius: 12 }} />
      </View>
    </View>
  );
}
