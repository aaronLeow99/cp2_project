import UsersRound from "lucide-react-native/icons/users-round";
import { createElement } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText } from "../../l1-controls";
import { useAppTranslation } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { useMayFallShort } from "./api";
import { hostWindow } from "./window";

/**
 * Tells the host that too few people may come on the day (ADR 0029, INV-13), after the web's
 * ShortfallNotice: the whole activity, in words, never who and never a percentage. With nothing to say
 * it shows nothing.
 */
export function ShortfallNotice({ activity, now }: { activity: Activity; now: number }) {
  const { t } = useAppTranslation();
  const { colors, radius, space } = useTheme();
  if (!useMayFallShort(activity.id, hostWindow(activity, now).mayFallShort)) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        flexDirection: "row",
        gap: space.md,
        padding: space.lg,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceMuted,
      }}
    >
      <View style={{ paddingTop: 2 }}>{createElement(UsersRound, { size: 20, strokeWidth: 1.75, color: colors.text })}</View>
      <View style={{ flex: 1, gap: space.xs }}>
        <AppText variant="card">{t("activity:manage.shortfall.title")}</AppText>
        <AppText>{t("activity:manage.shortfall.body")}</AppText>
      </View>
    </View>
  );
}
