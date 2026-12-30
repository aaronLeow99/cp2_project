import type { Ref } from "react";
import { Pressable, View } from "react-native";

import { useTheme } from "../l0-foundations";
import { AppText } from "../l1-controls/AppText";

export type PickerFieldProps = {
  label: string;
  /** The chosen value as text, or null while nothing is chosen. */
  text: string | null;
  placeholder: string;
  open: boolean;
  onPress: () => void;
  disabled?: boolean;
  hint?: string;
  error?: string;
  /** The text beside the field says it already. It stays the accessible name. */
  hideLabel?: boolean;
  /** The part to press, to bring a screen reader back to it. */
  ref?: Ref<View>;
};

/** A field that opens a sheet to choose from; it looks like a TextField. The label is its accessible name. */
export function PickerField({ label, text, placeholder, open, onPress, disabled = false, hint, error, hideLabel = false, ref }: PickerFieldProps) {
  const { colors, space } = useTheme();
  return (
    <View style={{ gap: space.xs, flexGrow: 1, flexBasis: 120 }}>
      {!hideLabel && <AppText variant="label">{label}</AppText>}
      <Pressable
        ref={ref}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={hint}
        accessibilityValue={{ text: text ?? placeholder }}
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={onPress}
        style={{
          minHeight: 48,
          justifyContent: "center",
          paddingVertical: space.sm,
          paddingHorizontal: space.lg,
          borderRadius: 24,
          borderWidth: 1,
          borderColor: error ? colors.danger : colors.input,
          backgroundColor: colors.surface,
          opacity: disabled ? 0.38 : 1,
        }}
      >
        <AppText style={{ color: text === null ? colors.textMuted : colors.text }}>{text ?? placeholder}</AppText>
      </Pressable>
      {hint !== undefined && <AppText variant="muted">{hint}</AppText>}
      {error !== undefined && error !== "" && <AppText variant="error">{error}</AppText>}
    </View>
  );
}
