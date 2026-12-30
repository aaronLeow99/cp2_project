// The star drawings of an activity (ui-spec 3.1, 7.2), after the web's ActivityStars.tsx: each layer
// of stars is one path, so a list of cards stays cheap to draw. Decoration only.
import { createElement, useId, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Defs, Path, RadialGradient, Rect, Stop } from "react-native-svg";

import { useTheme } from "../l0-foundations";
import { categoryIcon } from "../l0-foundations/category-visual";
import { LEVELS } from "../l0-foundations/level-visual";
import { CLUSTER_HEIGHT, CLUSTER_WIDTH, starCluster, starDust } from "../l0-foundations/stars";
import type { ActivityLevel } from "../lib/activity-facts";

const ICON = 28;
/** The central light in dp, whatever the picture's size: solid under the icon, then fading out. */
const LIGHT = 84;
const GLOW = [
  [0, 1],
  [19, 1],
  [26, 0.6],
  [38, 0.26],
  [52, 0.09],
  [84, 0],
] as const;

/**
 * The photo's place while an activity has none: a star cluster drawn from the activity id, whose
 * central light is the level gold and carries the category icon (`null` for none). It fills a 16:9 box.
 */
export function ActivityPlaceholder({ seed, level, icon }: { seed: string; level: ActivityLevel; icon: string | null | undefined }) {
  const { colors } = useTheme();
  const cluster = useMemo(() => starCluster(seed), [seed]);
  const id = useId();
  const gold = colors[LEVELS[level].gold];
  const [x, y] = [cluster.x * CLUSTER_WIDTH, cluster.y * CLUSTER_HEIGHT];
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: "100%", aspectRatio: 16 / 9, backgroundColor: colors.sky, overflow: "hidden" }}
    >
      <Svg width="100%" height="100%" viewBox={`0 0 ${CLUSTER_WIDTH} ${CLUSTER_HEIGHT}`} preserveAspectRatio="xMidYMid slice">
        <Defs>
          <RadialGradient
            id={`${id}-haze`}
            gradientUnits="userSpaceOnUse"
            cx={0}
            cy={0}
            r={1}
            gradientTransform={`translate(${x} ${y}) rotate(${cluster.tilt}) scale(150 ${85 * cluster.flat})`}
          >
            <Stop offset={0} stopColor={gold} stopOpacity={0.44} />
            <Stop offset={0.5} stopColor={gold} stopOpacity={0.16} />
            <Stop offset={1} stopColor={gold} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={CLUSTER_WIDTH} height={CLUSTER_HEIGHT} fill={`url(#${id}-haze)`} />
        {cluster.stars.map(({ path, width, opacity }) => (
          <Path key={width} d={path} stroke={colors.skyStar} strokeWidth={width} strokeOpacity={opacity} strokeLinecap="round" />
        ))}
        <Path d={cluster.golden} stroke={gold} strokeWidth={1.8} strokeLinecap="round" />
        <Path d={cluster.spikes} stroke={colors.skyStar} strokeWidth={0.6} strokeOpacity={0.7} />
      </Svg>
      <View
        style={{
          position: "absolute",
          left: `${cluster.x * 100}%`,
          top: `${cluster.y * 100}%`,
          width: LIGHT * 2,
          height: LIGHT * 2,
          marginLeft: -LIGHT,
          marginTop: -LIGHT,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Svg width={LIGHT * 2} height={LIGHT * 2} style={StyleSheet.absoluteFill}>
          <Defs>
            <RadialGradient id={`${id}-light`} gradientUnits="userSpaceOnUse" cx={LIGHT} cy={LIGHT} r={LIGHT}>
              {GLOW.map(([at, opacity]) => (
                <Stop key={at} offset={at / LIGHT} stopColor={gold} stopOpacity={opacity} />
              ))}
            </RadialGradient>
          </Defs>
          <Rect width={LIGHT * 2} height={LIGHT * 2} fill={`url(#${id}-light)`} />
        </Svg>
        {icon !== null && createElement(categoryIcon(icon), { size: ICON, color: colors.onLevel })}
      </View>
    </View>
  );
}

/** Star dust over the card's info area, in the level gold at 6% (ui-spec 3.1). */
export function StarDust({ seed, level }: { seed: string; level: ActivityLevel }) {
  const { colors } = useTheme();
  const dust = useMemo(() => starDust(seed), [seed]);
  const gold = colors[LEVELS[level].gold];
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Path d={dust.fine} stroke={gold} strokeOpacity={0.06} strokeWidth={1.5} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        <Path d={dust.coarse} stroke={gold} strokeOpacity={0.06} strokeWidth={3} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </Svg>
    </View>
  );
}
