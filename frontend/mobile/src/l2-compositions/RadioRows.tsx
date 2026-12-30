import { Pressable, View } from "react-native";

import { useTheme } from "../l0-foundations";
import { AppText } from "../l1-controls/AppText";

type Props = {
  /** What is chosen, when nothing above the rows says it to a screen reader. */
  label?: string;
  options: readonly { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
};

/** The rows of a sheet that asks for one of a list, such as a category. */
export function RadioRows({ label, options, value, onChange }: Props) {
  const { colors, fonts, radius, space } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            onPress={() => onChange(option.value)}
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
  );
}
