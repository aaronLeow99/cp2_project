import { useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";

import { motion, useTheme } from "../l0-foundations";
import { PressableScale } from "./PressableScale";

export type ButtonVariant = "primary" | "secondary" | "outline" | "danger" | "link";

type Props = {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  /** A request is running: the button keeps its size, ignores presses and shows a spinner after 300 ms. */
  pending?: boolean;
  /** A toggle in a group, such as a filter choice. */
  selected?: boolean;
  accessibilityLabel?: string;
  accessibilityRole?: "button" | "link" | "tab";
};

/** True once `on` has lasted for `spinnerDelay`, so a short wait shows nothing (ui-spec 3.8). */
function useDelayed(on: boolean): boolean {
  const [late, setLate] = useState(false);
  if (!on && late) setLate(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setLate(true), motion.spinnerDelay);
    return () => clearTimeout(timer);
  }, [on]);
  return on && late;
}

/** A 48 dp pill with pressed, selected, pending and disabled states (ui-spec 4.2, 5). */
export function Button({
  label,
  onPress,
  variant = "secondary",
  disabled = false,
  pending = false,
  selected,
  accessibilityLabel,
  accessibilityRole = "button",
}: Props) {
  const { colors, fonts, space } = useTheme();
  const filled = variant === "primary" || variant === "danger" || selected === true;
  const fill = variant === "danger" ? colors.danger : filled ? colors.primary : variant === "secondary" ? colors.surfaceMuted : "transparent";
  const color = filled ? colors.primaryFg : variant === "link" ? colors.teal : colors.text;
  const waiting = useDelayed(pending);
  return (
    <PressableScale
      radius={24}
      aurora={variant === "primary"}
      accessibilityRole={accessibilityRole}
      // Always named: Android keeps the word "busy" as the name of an unnamed button after the wait is over.
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled, selected, busy: pending }}
      disabled={disabled}
      onPress={pending ? undefined : onPress}
      containerStyle={{ opacity: disabled ? 0.38 : 1 }}
      style={{
        minHeight: 48,
        justifyContent: "center",
        alignItems: "center",
        paddingVertical: space.sm,
        paddingHorizontal: variant === "link" ? space.sm : space.xl,
        borderWidth: variant === "outline" && !filled ? 1 : 0,
        borderColor: colors.input,
        backgroundColor: fill,
      }}
    >
      {waiting && (
        <View style={{ position: "absolute", left: 5, top: 0, bottom: 0, justifyContent: "center" }}>
          <ActivityIndicator size={14} color={color} />
        </View>
      )}
      <Text style={{ color, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, textAlign: "center" }}>{label}</Text>
    </PressableScale>
  );
}
