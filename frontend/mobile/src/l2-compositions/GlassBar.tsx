// A frosted bar over scrolling content (ui-spec 3.2, M2 and M3), for navigation and controls only.
// On Android the blur needs the content wrapped in a `BlurTargetView`; pass that view's ref as
// `target`. It blurs on Android 12 and later; before that, or without a target, the bar is solid.
// The content needs a background of its own inside that view. The bar does not see the view's, and shows the
// window's instead, which keeps the colour the App was started with.
import { BlurView } from "expo-blur";
import type { ReactNode, RefObject } from "react";
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { onPhoto, useTheme } from "../l0-foundations";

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

/** The picture a control lies on: the `BlurTargetView` around it, and whether it is a host's photo or a drawing. */
export type PictureBelow = { target: RefObject<View | null>; isPhoto: boolean };

type PictureGlassProps = {
  /** Undefined once the control has left the picture, such as on the solid bar of a page that was scrolled. */
  below: PictureBelow | undefined;
  /** An `IconButton` in the colour of text. */
  children: ReactNode;
};

/**
 * Glass behind a round control on a picture (ui-spec 3.2, M2p): clearer than a bar, so the picture shows around the
 * icon. A photo can be all white, so 35% black lies under the glass there.
 */
export function PictureGlass({ below, children }: PictureGlassProps) {
  const { colors } = useTheme();
  return (
    <View style={{ borderRadius: 24, overflow: "hidden" }}>
      {below && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {canBlur && <BlurView blurTarget={below.target} blurMethod="dimezisBlurViewSdk31Plus" tint="default" intensity={40} style={StyleSheet.absoluteFill} />}
          {below.isPhoto && <View style={[StyleSheet.absoluteFill, { backgroundColor: onPhoto.shade, opacity: 0.35 }]} />}
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.surface, opacity: canBlur ? 0.48 : 1 }]} />
        </View>
      )}
      {children}
    </View>
  );
}
