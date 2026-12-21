import type { ReactNode } from "react";
import { Pressable } from "react-native";

import { useTheme } from "../l0-foundations";

type Props = {
  /** What the button does; an icon has no text of its own, so this is required. */
  accessibilityLabel: string;
  onPress: () => void;
  children: ReactNode;
  disabled?: boolean;
};

/** A round 48 dp touch target around an icon or avatar. */
export function IconButton({ accessibilityLabel, onPress, children, disabled = false }: Props) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 48,
        height: 48,
        borderRadius: 24,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: pressed ? colors.primarySoft : "transparent",
        opacity: disabled ? 0.55 : 1,
      })}
    >
      {children}
    </Pressable>
  );
}
