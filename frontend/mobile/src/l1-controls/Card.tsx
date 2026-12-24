import type { ReactNode } from "react";
import { View, type ViewStyle } from "react-native";

import { useTheme } from "../l0-foundations";
import { PressableScale } from "./PressableScale";

type Props = {
  children: ReactNode;
  /** Makes the whole card a touch target, such as a link to an activity. */
  onPress?: () => void;
  accessibilityRole?: "button" | "link";
  accessibilityLabel?: string;
};

/** A solid surface with a border (M1, ui-spec 3.2). */
export function Card({ children, onPress, accessibilityRole = "link", accessibilityLabel }: Props) {
  const { colors, radius, space } = useTheme();
  const base: ViewStyle = {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.sm,
  };
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <PressableScale radius={radius.lg} accessibilityRole={accessibilityRole} accessibilityLabel={accessibilityLabel} onPress={onPress} style={base}>
      {children}
    </PressableScale>
  );
}
