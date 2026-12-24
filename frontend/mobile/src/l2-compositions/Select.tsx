import { useState } from "react";
import { Pressable, View } from "react-native";

import { useTheme } from "../l0-foundations";
import { AppText } from "../l1-controls/AppText";
import { PickerField } from "./PickerField";
import { Sheet } from "./Sheet";

export type SelectOption = { value: string; label: string };

type Props = {
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  /** Shown while nothing is chosen. */
  placeholder: string;
  /** The close button of the list. */
  closeLabel: string;
  disabled?: boolean;
  hint?: string;
  error?: string;
};

/**
 * A choice from a list (React Native has no native select). The field opens a sheet of radio rows;
 * the label is its accessible name and the chosen text its value.
 */
export function Select({ label, value, options, onChange, placeholder, closeLabel, disabled = false, hint, error }: Props) {
  const { colors, fonts, radius, space } = useTheme();
  const [open, setOpen] = useState(false);
  const chosen = options.find((option) => option.value === value);

  return (
    <View style={{ flexGrow: 1, flexBasis: 120 }}>
      <PickerField
        label={label}
        text={chosen?.label ?? null}
        placeholder={placeholder}
        open={open}
        disabled={disabled}
        hint={hint}
        error={error}
        onPress={() => setOpen(true)}
      />
      <Sheet visible={open} title={label} onClose={() => setOpen(false)} closeLabel={closeLabel}>
        <View accessibilityRole="radiogroup">
          {options.map((option) => {
            const selected = option.value === value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                onPress={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                style={({ pressed }) => ({
                  minHeight: 48,
                  justifyContent: "center",
                  paddingHorizontal: space.md,
                  borderRadius: radius.sm,
                  backgroundColor: selected ? colors.primarySoft : pressed ? colors.surfaceMuted : "transparent",
                })}
              >
                <AppText style={selected ? { fontFamily: fonts.semibold } : undefined}>{option.label}</AppText>
              </Pressable>
            );
          })}
        </View>
      </Sheet>
    </View>
  );
}
