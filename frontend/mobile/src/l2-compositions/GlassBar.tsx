// A frosted bar over scrolling content (ui-spec 3.2, M2 and M3), for navigation and controls only.
// On Android the blur needs the content wrapped in a `BlurTargetView`; pass that view's ref as
// `target`. It blurs on Android 12 and later; before that, or without a target, the bar is solid.
import { BlurView } from "expo-blur";
import type { ReactNode, RefObject } from "react";
import { Platform, View, type StyleProp, type ViewStyle } from "react-native";

import { useTheme } from "../l0-foundations";

type Props = {
  target?: RefObject<View | null>;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
};

const canBlur = Platform.OS === "android" && Platform.Version >= 31;

export function GlassBar({ target, children, style }: Props) {
  const { colors, scheme } = useTheme();
  const edge: ViewStyle = { borderTopWidth: 1, borderColor: colors.glassEdge, overflow: "hidden" };
  if (!canBlur || !target) return <View style={[edge, { backgroundColor: colors.surface }, style]}>{children}</View>;
  return (
    <BlurView blurTarget={target} blurMethod="dimezisBlurViewSdk31Plus" tint={scheme} intensity={60} style={[edge, style]}>
      <View style={{ flexGrow: 1, backgroundColor: colors.glass }}>{children}</View>
    </BlurView>
  );
}
