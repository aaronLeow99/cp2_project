import { useEffect } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";

import { motion, useTheme } from "../l0-foundations";

const WIDTH = 52;
const HEIGHT = 32;
const BORDER = 2;
const THUMB = { on: 24, off: 16 } as const;
/** The space between the thumb and the edge, the same on every side. */
const gap = (size: number) => (HEIGHT - size) / 2 - BORDER;

/**
 * The picture of a switch; the row around it is the control and says its state. On is a filled track with
 * a large thumb at the right, off an outlined one with a small thumb at the left, so the state never
 * depends on one colour. The thumb always lies on the track: the system's own is wider than its track,
 * and in dark its edge disappeared into the card.
 */
export function SwitchMark({ on }: { on: boolean }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const size = on ? THUMB.on : THUMB.off;
  const target = on ? WIDTH - 2 * BORDER - THUMB.on - gap(THUMB.on) : gap(THUMB.off);
  const left = useSharedValue(target);
  useEffect(() => {
    left.set(reduced ? target : withTiming(target, { duration: motion.state }));
  }, [left, reduced, target]);
  const place = useAnimatedStyle(() => ({ transform: [{ translateX: left.get() }] }));
  return (
    <View
      style={{
        width: WIDTH,
        height: HEIGHT,
        justifyContent: "center",
        borderRadius: HEIGHT / 2,
        borderWidth: BORDER,
        borderColor: on ? colors.primary : colors.input,
        backgroundColor: on ? colors.primary : colors.surfaceMuted,
      }}
    >
      <Animated.View style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: on ? colors.primaryFg : colors.textMuted }, place]} />
    </View>
  );
}
