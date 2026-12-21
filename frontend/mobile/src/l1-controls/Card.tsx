import type { ReactNode } from "react";
import { Pressable, View, type ViewStyle } from "react-native";

import { useTheme } from "../l0-foundations";

type Props = {
  children: ReactNode;
  /** Makes the whole card a touch target, such as a link to an activity. */
  onPress?: () => void;
  accessibilityRole?: "button" | "link";
  accessibilityLabel?: string;
};

/** A solid surface with a border (no glass blur on Android yet). */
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
    <Pressable
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [base, pressed && { backgroundColor: colors.surfaceMuted }]}
    >
      {children}
    </Pressable>
  );
}
