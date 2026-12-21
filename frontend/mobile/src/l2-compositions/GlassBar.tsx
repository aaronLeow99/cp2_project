// A frosted-glass bar laid over scrolling content (owner requirement, 2026-12-22): the content
// shows faintly through it, blurred, and the bar's own tint keeps the text readable in light and
// dark. On Android the blur needs the content wrapped in a `BlurTargetView`; pass that view's ref
// as `target`. Below Android 12 the system's RenderEffect is missing, so the blur falls back to
// expo-blur's software method, and where no blur is possible the tint alone makes a solid bar.
import { BlurView } from "expo-blur";
import type { ReactNode, RefObject } from "react";
import { Platform, View, type StyleProp, type ViewStyle } from "react-native";

import { useTheme } from "../l0-foundations";

type Props = {
  target: RefObject<View | null>;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
};

const method = Platform.OS === "android" && Platform.Version >= 31 ? "dimezisBlurViewSdk31Plus" : "dimezisBlurView";

export function GlassBar({ target, children, style }: Props) {
  const { colors, scheme } = useTheme();
  // The tint is the page background at 62 % so the row reads as part of the page, not a slab.
  const veil = scheme === "dark" ? "rgba(10,10,10,0.62)" : "rgba(245,245,245,0.62)";
  return (
    <BlurView
      blurTarget={target}
      blurMethod={method}
      tint={scheme === "dark" ? "dark" : "light"}
      intensity={60}
      style={[{ borderBottomWidth: 1, borderBottomColor: colors.border, overflow: "hidden" }, style]}
    >
      <View style={{ backgroundColor: veil }}>{children}</View>
    </BlurView>
  );
}
