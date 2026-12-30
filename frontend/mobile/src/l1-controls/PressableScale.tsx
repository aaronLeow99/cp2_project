import { useRef, useState, type ReactNode } from "react";
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { motion, useTheme } from "../l0-foundations";
import { AuroraEdge } from "./AuroraEdge";

type Props = Omit<PressableProps, "children" | "style"> & {
  children: ReactNode;
  /** The look of the pressed surface; its corners are `radius`. */
  style?: StyleProp<ViewStyle>;
  radius: number;
  /** Layout of the outer box, such as `flex: 1` in a grid. */
  containerStyle?: StyleProp<ViewStyle>;
  /** Activity cards and filled primary buttons light their edge while pressed (ui-spec 3.7). */
  aurora?: boolean;
};

/**
 * The pressed state of every control (ui-spec 4.2): scale 0.975 and a 10% state layer within 100 ms,
 * and the aurora where the spec gives one. Reduced motion keeps the layer and drops the scale.
 */
export function PressableScale({ children, style, radius, containerStyle, aurora = false, disabled, onPress, onPressIn, onPressOut, ...props }: Props) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const press = useSharedValue(0);
  const light = useSharedValue(0);
  const [lit, setLit] = useState(false);
  const held = useRef(false);
  const scale = useAnimatedStyle(() => ({ transform: [{ scale: reduced ? 1 : 1 - 0.025 * press.get() }] }));
  const layer = useAnimatedStyle(() => ({ opacity: press.get() }));
  const edge = useAnimatedStyle(() => ({ opacity: light.get() }));
  return (
    <Animated.View style={[containerStyle, scale]}>
      {aurora && <AuroraEdge radius={radius} lit={lit} style={edge} />}
      <Pressable
        disabled={disabled}
        {...props}
        onPressIn={(event) => {
          held.current = true;
          press.set(withTiming(1, { duration: motion.press }));
          if (aurora) {
            setLit(true);
            light.set(1);
          }
          onPressIn?.(event);
        }}
        onPressOut={(event) => {
          held.current = false;
          press.set(withTiming(0, { duration: motion.release }));
          if (aurora) light.set(withTiming(0, { duration: motion.release }));
          onPressOut?.(event);
        }}
        onPress={
          onPress &&
          ((event) => {
            // After a quick tap React Native calls onPressOut from a timer, which waits while `onPress` builds a
            // sheet or a page. Reanimated takes a value that stands still for a second as the final one, and the
            // control could stay pressed. So the UI thread gets the whole press before that work starts.
            if (held.current) {
              press.set(withSequence(withTiming(1, { duration: motion.press }), withTiming(0, { duration: motion.release })));
              if (aurora) light.set(withDelay(motion.press, withTiming(0, { duration: motion.release })));
            }
            onPress(event);
          })
        }
        style={[{ borderRadius: radius, overflow: "hidden" }, style]}
      >
        {children}
        <Animated.View
          pointerEvents="none"
          style={[{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, backgroundColor: colors.pressed }, layer]}
        />
      </Pressable>
    </Animated.View>
  );
}
