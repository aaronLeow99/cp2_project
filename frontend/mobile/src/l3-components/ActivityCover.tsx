// The top of the activity screen (ui-spec 7.2, ActivityCover): the activity's picture, or its star
// placeholder until photos exist, with the title and date on its lower part and the 2 dp level line.
// The shade is at least 60% black behind the text, so white text stays readable on any picture, and
// the cover grows with a long title instead of cutting it.
import { formatDay } from "@gatherx/i18n/time";
import { useId } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { onPhoto, useTheme } from "../l0-foundations";
import { LEVELS } from "../l0-foundations/level-visual";
import { AppText } from "../l1-controls";
import { useLocale } from "../lib/i18n";
import type { Activity } from "../lib/models";
import { ActivityPlaceholder } from "./ActivityStars";

function Shade({ from, to }: { from: number; to: number }) {
  const id = useId();
  return (
    <Svg width="100%" height="100%" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset={0} stopColor={onPhoto.shade} stopOpacity={from} />
          <Stop offset={1} stopColor={onPhoto.shade} stopOpacity={to} />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

const TEXT_SHADE = 0.72;
const FADE = 56;

export function ActivityCover({ activity, icon, topInset }: { activity: Activity; icon: string | undefined; topInset: number }) {
  const { colors, space } = useTheme();
  const locale = useLocale();
  return (
    <View style={{ backgroundColor: colors.sky, borderBottomWidth: 2, borderBottomColor: colors[LEVELS[activity.level].gold] }}>
      <View style={[StyleSheet.absoluteFill, { top: topInset }]}>
        <ActivityPlaceholder seed={activity.id} level={activity.level} icon={icon} />
      </View>
      {/* Behind the status bar and the back button. */}
      <View style={{ height: topInset + 64 }}>
        <Shade from={0.6} to={0} />
      </View>
      <View style={{ height: 96 }} />
      <View style={{ height: FADE }}>
        <Shade from={0} to={TEXT_SHADE} />
      </View>
      <View style={{ paddingHorizontal: space.xl, paddingBottom: space.lg, gap: space.xs }}>
        <View style={[StyleSheet.absoluteFill, { backgroundColor: onPhoto.shade, opacity: TEXT_SHADE }]} />
        <AppText variant="label" style={{ color: onPhoto.text }}>{formatDay(activity.starts_at, locale)}</AppText>
        <AppText variant={activity.title.length > 40 ? "title" : "display"} accessibilityRole="header" style={{ color: onPhoto.text }}>
          {activity.title}
        </AppText>
      </View>
    </View>
  );
}
