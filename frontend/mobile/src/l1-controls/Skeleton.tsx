import { useEffect } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";

import { useTheme } from "../l0-foundations";

/** A grey stand-in with the size of what is loading, so nothing shifts. Still under reduced motion. */
export function Skeleton({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors, radius } = useTheme();
  const reduced = useReducedMotion();
  const opacity = useSharedValue(1);
  useEffect(() => {
    if (reduced) return;
    opacity.set(withRepeat(withTiming(0.5, { duration: 1000 }), -1, true));
    return () => cancelAnimation(opacity);
  }, [opacity, reduced]);
  const pulse = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ borderRadius: radius.xs, backgroundColor: colors.surfaceMuted }, style, pulse]}
    />
  );
}
