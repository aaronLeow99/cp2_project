// The top of the activity screen (ui-spec 7.2, ActivityCover): the activity's picture, with the title and
// date on its lower part and the 2 dp level line. The shade is at least 60% black behind the text, so
// white text stays readable on any picture, and the cover grows with a long title instead of cutting it.
import { formatDay } from "@gatherx/i18n/time";
import { useId, type ReactNode } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { onPhoto, useTheme } from "../l0-foundations";
import { LEVELS } from "../l0-foundations/level-visual";
import { AppText } from "../l1-controls";
import { useLocale } from "../lib/i18n";
import type { Activity } from "../lib/models";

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

const TOP = 64;

/** Over the top of the cover, behind the status bar and the buttons. It stays there while the cover scrolls. */
export function TopShade({ topInset }: { topInset: number }) {
  return (
    <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, height: topInset + TOP }}>
      <Shade from={0.6} to={0} />
    </View>
  );
}

const TEXT_SHADE = 0.72;
const FADE = 56;

/** `picture` is a 16:9 box. */
export function ActivityCover({ activity, picture, topInset }: { activity: Activity; picture: ReactNode; topInset: number }) {
  const { colors, space } = useTheme();
  const locale = useLocale();
  const window = useWindowDimensions();
  return (
    <View
      style={{
        // The card's shape below the status bar, but not most of a screen that is wide and low.
        minHeight: topInset + Math.min((window.width * 9) / 16, window.height * 0.4),
        justifyContent: "space-between",
        overflow: "hidden",
        backgroundColor: colors.sky,
        borderBottomWidth: 2,
        borderBottomColor: colors[LEVELS[activity.level].gold],
      }}
    >
      {/* It fills the cover, also behind the status bar, so a little of its sides is cut off. */}
      <View style={{ position: "absolute", top: 0, bottom: 0, alignSelf: "center", justifyContent: "center", aspectRatio: 16 / 9, minWidth: "100%" }}>{picture}</View>
      {/* Room for the status bar and the buttons, on <TopShade>. */}
      <View style={{ height: topInset + TOP }} />
      <View style={{ paddingHorizontal: space.xl, paddingBottom: space.lg, gap: space.xs }}>
        <View style={{ position: "absolute", top: -FADE, left: 0, right: 0, height: FADE }}>
          <Shade from={0} to={TEXT_SHADE} />
        </View>
        <View style={[StyleSheet.absoluteFill, { backgroundColor: onPhoto.shade, opacity: TEXT_SHADE }]} />
        <AppText variant="label" style={{ color: onPhoto.text }}>{formatDay(activity.starts_at, locale)}</AppText>
        <AppText variant={activity.title.length > 40 ? "title" : "display"} accessibilityRole="header" style={{ color: onPhoto.text }}>
          {activity.title}
        </AppText>
      </View>
    </View>
  );
}
