import { useId, useState } from "react";
import Animated, { type AnimatedStyle } from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import type { ViewStyle } from "react-native";

import { useTheme } from "../l0-foundations";

const WIDTH = 2;

/**
 * The aurora (ui-spec 3.7): a thin light from teal to violet just outside the edge of what is being
 * pressed. It is drawn once and only its opacity changes; it never covers the picture or the text.
 */
export function AuroraEdge({ radius, style }: { radius: number; style: AnimatedStyle<ViewStyle> }) {
  const { colors } = useTheme();
  const id = useId();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const round = Math.min(radius + WIDTH, size.height / 2);
  return (
    <Animated.View
      pointerEvents="none"
      onLayout={({ nativeEvent }) => setSize(nativeEvent.layout)}
      style={[{ position: "absolute", top: -WIDTH, bottom: -WIDTH, left: -WIDTH, right: -WIDTH }, style]}
    >
      {size.width > 0 && (
        <Svg width={size.width} height={size.height}>
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={colors.teal} />
              <Stop offset="1" stopColor={colors.violet} />
            </LinearGradient>
          </Defs>
          <Rect
            x={WIDTH / 2}
            y={WIDTH / 2}
            width={size.width - WIDTH}
            height={size.height - WIDTH}
            rx={round}
            stroke={`url(#${id})`}
            strokeWidth={WIDTH}
            fill="none"
          />
        </Svg>
      )}
    </Animated.View>
  );
}
