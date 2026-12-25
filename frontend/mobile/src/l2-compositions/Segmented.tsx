import { Pressable, View } from "react-native";

import { useTheme } from "../l0-foundations";
import { AppText } from "../l1-controls/AppText";

type Props<T extends string> = {
  label: string;
  options: readonly { value: T; label: string }[];
  /** The chosen option, or "" while nothing is chosen. */
  value: T | "";
  onChange: (value: T) => void;
  disabled?: boolean;
  error?: string;
};

/** Two or three short options side by side, exactly one chosen (ui-spec 6, SegmentedControl). Long labels wrap onto a new line. */
export function Segmented<T extends string>({ label, options, value, onChange, disabled = false, error }: Props<T>) {
  const { colors, fonts, radius, space } = useTheme();
  return (
    <View style={{ gap: space.xs }}>
      <AppText variant="label">{label}</AppText>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: space.xs,
          padding: space.xs,
          borderRadius: radius.lg,
          borderWidth: 1,
          borderColor: error ? colors.danger : colors.border,
          backgroundColor: colors.surfaceMuted,
          opacity: disabled ? 0.38 : 1,
        }}
      >
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled }}
              disabled={disabled}
              onPress={() => onChange(option.value)}
              style={({ pressed }) => ({
                flexGrow: 1,
                minWidth: 72,
                minHeight: 48,
                alignItems: "center",
                justifyContent: "center",
                paddingHorizontal: space.md,
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: selected ? colors.text : "transparent",
                backgroundColor: selected ? colors.surface : pressed ? colors.primarySoft : "transparent",
              })}
            >
              <AppText style={{ color: selected ? colors.text : colors.textMuted, fontFamily: fonts.semibold, fontSize: 14, textAlign: "center" }}>
                {option.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      {error !== undefined && error !== "" && <AppText variant="error">{error}</AppText>}
    </View>
  );
}
