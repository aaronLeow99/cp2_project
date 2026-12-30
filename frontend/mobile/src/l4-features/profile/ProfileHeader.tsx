import { formatDate } from "@gatherx/i18n/time";
import MapPin from "lucide-react-native/icons/map-pin";
import { createElement, type ReactNode } from "react";
import { Image, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Avatar } from "../../l1-controls";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import type { ProfileView } from "./api";

type Props = {
  view: Pick<ProfileView, "display_name" | "username" | "bio" | "location_name" | "member_since">;
  /** The pictures, ready to draw. */
  avatar: string | null | undefined;
  banner: string | null | undefined;
  action?: ReactNode;
};

/** The top of a profile, and its preview on Edit profile. */
export function ProfileHeader({ view, avatar, banner, action }: Props) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, radius, space } = useTheme();
  return (
    <View style={{ borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, overflow: "hidden" }}>
      <View style={{ aspectRatio: 3, backgroundColor: colors.surfaceMuted }}>
        {banner && <Image accessible={false} source={{ uri: banner }} resizeMode="cover" style={{ width: "100%", height: "100%" }} />}
      </View>
      <View style={{ padding: space.lg, paddingTop: 0, gap: space.xs }}>
        <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: space.md }}>
          <View style={{ marginTop: -36, padding: 4, borderRadius: 44, backgroundColor: colors.surface }}>
            <Avatar name={view.display_name} uri={avatar} size={80} />
          </View>
          {action}
        </View>
        <AppText variant="title">{view.display_name}</AppText>
        <AppText variant="muted">@{view.username}</AppText>
        {view.location_name && (
          <View accessible accessibilityLabel={`${t("app:profile.location")}: ${view.location_name}`} style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
            {createElement(MapPin, { size: 16, strokeWidth: 1.75, color: colors.textMuted })}
            <AppText variant="muted" style={{ flexShrink: 1 }}>{view.location_name}</AppText>
          </View>
        )}
        {view.bio && <AppText style={{ marginTop: space.sm }}>{view.bio}</AppText>}
        <AppText variant="muted" style={{ marginTop: space.sm }}>{t("profile:joined", { date: formatDate(view.member_since, locale) })}</AppText>
      </View>
    </View>
  );
}
