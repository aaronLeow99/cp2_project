// ActivityCard (web_architecture section 10, layout sample For You), after the web's
// components/common/ActivityCard.tsx: a cover in the category's tint with the category icon and
// name (the tint never identifies a category alone), the price, seats and start time; title, day
// and area below. The whole card is one touch target; its accessible name is its visible text, in
// reading order.
import { isCategoryCode } from "@gatherx/i18n/metadata";
import { formatPrice } from "@gatherx/i18n/format";
import { formatDay, formatTime } from "@gatherx/i18n/time";
import { createElement } from "react";
import { Pressable, View } from "react-native";

import { useAppTranslation, useLocale } from "../lib/i18n";
import { AppText } from "../l1-controls";
import { useTheme } from "../l0-foundations";
import type { Activity } from "../lib/models";
import { categoryIcon, coverKey } from "../l0-foundations/category-visual";
import { viewerOf } from "../lib/viewer";

export type CardCategory = { code: string; name: string; icon?: string; cover_color_key?: string };

type Props = {
  activity: Activity;
  category: CardCategory | undefined;
  areaName?: string;
  /** Runs when the card is activated (For You records the click). */
  onOpen: () => void;
};

export function ActivityCard({ activity, category, areaName, onOpen }: Props) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, covers, fonts, radius, space } = useTheme();
  const cover = covers[coverKey(category?.cover_color_key)];
  const categoryName = category ? (isCategoryCode(category.code) ? t(`categories:${category.code}`) : category.name) : "";
  const price = formatPrice(activity.fee_minor_units, activity.currency) ?? t("home:card.free");
  const full = activity.confirmed_count >= activity.max_players;
  const slots = full
    ? `${t("home:card.full")} · ${t("home:card.waitlist", { count: activity.waitlist_count })}`
    : t("home:card.joined", { confirmed: activity.confirmed_count, max: activity.max_players });
  const role = viewerOf(activity).role.kind;
  const tag = role === "host" ? t("home:card.hosting") : role === "member" ? t("home:card.member") : null;
  const paid = activity.fee_minor_units > 0;
  const pill = { borderRadius: radius.sm / 2, paddingHorizontal: space.sm, paddingVertical: 2 } as const;

  return (
    <Pressable
      accessibilityRole="link"
      onPress={onOpen}
      style={({ pressed }) => ({ gap: space.sm, opacity: pressed ? 0.85 : 1 })}
    >
      <View
        style={{
          height: 132,
          borderRadius: radius.lg,
          backgroundColor: cover.bg,
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          paddingBottom: 28,
          overflow: "hidden",
        }}
      >
        {createElement(categoryIcon(category?.icon), { size: 28, color: cover.fg })}
        <AppText style={{ color: cover.fg, fontFamily: fonts.display, fontSize: 14 }}>{categoryName}</AppText>
        <View style={{ position: "absolute", top: space.sm, left: space.sm, ...pill, backgroundColor: paid ? colors.primary : colors.surface }}>
          <AppText style={{ color: paid ? colors.primaryFg : colors.text, fontFamily: fonts.bold, fontSize: 11 }}>{price}</AppText>
        </View>
        {tag && (
          <View style={{ position: "absolute", top: space.sm, right: space.sm, ...pill, backgroundColor: colors.text }}>
            <AppText style={{ color: colors.bg, fontFamily: fonts.bold, fontSize: 11 }}>{tag}</AppText>
          </View>
        )}
        <View
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            flexDirection: "row",
            justifyContent: "space-between",
            gap: space.sm,
            paddingHorizontal: space.md,
            paddingVertical: 6,
            backgroundColor: colors.surface,
            opacity: 0.92,
          }}
        >
          <AppText style={{ color: full ? colors.danger : colors.text, fontFamily: fonts.semibold, fontSize: 11, flexShrink: 1 }}>{slots}</AppText>
          <AppText style={{ color: colors.text, fontFamily: fonts.semibold, fontSize: 11 }}>{formatTime(activity.starts_at, locale)}</AppText>
        </View>
      </View>
      <View style={{ gap: 2 }}>
        <AppText numberOfLines={2} style={{ fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22 }}>
          {activity.title}
        </AppText>
        <AppText variant="muted">{formatDay(activity.starts_at, locale)}</AppText>
        {areaName ? <AppText variant="muted">{areaName}</AppText> : null}
      </View>
    </Pressable>
  );
}
