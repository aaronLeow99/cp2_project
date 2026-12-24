import { Pressable, Text } from "react-native";

import { useTheme } from "../l0-foundations";

export type ButtonVariant = "primary" | "secondary" | "danger" | "link";

type Props = {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  /** A toggle in a group, such as a filter choice. */
  selected?: boolean;
  accessibilityLabel?: string;
  accessibilityRole?: "button" | "link" | "tab";
};

/** A 48 dp touch target with pressed, selected and disabled states. */
export function Button({
  label,
  onPress,
  variant = "secondary",
  disabled = false,
  selected,
  accessibilityLabel,
  accessibilityRole = "button",
}: Props) {
  const { colors, fonts, radius, space } = useTheme();
  const filled = variant === "primary" || variant === "danger" || selected === true;
  const fill = variant === "danger" ? colors.danger : colors.primary;
  const pressedFill = variant === "danger" ? colors.dangerHover : colors.primaryHover;
  const textColor = filled ? colors.primaryFg : colors.text;

  return (
    <Pressable
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 48,
        justifyContent: "center",
        alignItems: "center",
        paddingHorizontal: variant === "link" ? space.sm : space.lg,
        borderRadius: radius.sm,
        borderWidth: variant === "link" ? 0 : 1,
        borderColor: filled ? fill : colors.border,
        backgroundColor: filled
          ? pressed
            ? pressedFill
            : fill
          : pressed
            ? colors.primarySoft
            : variant === "link"
              ? "transparent"
              : colors.surface,
        opacity: disabled ? 0.55 : 1,
      })}
    >
      <Text
        style={{
          color: textColor,
          fontFamily: fonts.semibold,
          fontSize: 15,
          textAlign: "center",
          textDecorationLine: variant === "link" ? "underline" : "none",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
