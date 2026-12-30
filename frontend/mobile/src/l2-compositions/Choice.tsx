import Check from "lucide-react-native/icons/check";
import { Pressable, View } from "react-native";

import { useTheme } from "../l0-foundations";
import { AppText } from "../l1-controls/AppText";

type CheckRowProps = {
  label: string;
  /** When the visible label needs more context, such as which category it pins. */
  accessibilityLabel?: string;
  checked: boolean;
  onPress: () => void;
  disabled?: boolean;
};

/** A row that toggles on and off, such as an interest. 48 dp tall. */
export function CheckRow({ label, accessibilityLabel, checked, onPress, disabled = false }: CheckRowProps) {
  const { colors, radius, space } = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.md, opacity: disabled ? 0.38 : 1 }}
    >
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: radius.xs / 2,
          borderWidth: 2,
          borderColor: checked ? colors.primary : colors.input,
          backgroundColor: checked ? colors.primary : colors.surface,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {checked && <Check size={16} strokeWidth={3} color={colors.primaryFg} />}
      </View>
      <AppText style={{ flexShrink: 1 }}>{label}</AppText>
    </Pressable>
  );
}

type ChipProps = {
  label: string;
  selected: boolean;
  onPress: () => void;
  /** Any number of the group can be picked, such as tags. */
  multiple?: boolean;
  disabled?: boolean;
};

/** One choice of a small group; exactly one can be picked, such as a level, unless `multiple`. */
export function Chip({ label, selected, onPress, multiple = false, disabled = false }: ChipProps) {
  const { colors, fonts, space } = useTheme();
  return (
    <Pressable
      accessibilityRole={multiple ? "checkbox" : "radio"}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: 48,
        justifyContent: "center",
        paddingHorizontal: space.lg,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: selected ? colors.primary : colors.input,
        backgroundColor: selected ? colors.primary : colors.surface,
        opacity: disabled ? 0.38 : 1,
      }}
    >
      <AppText style={{ color: selected ? colors.primaryFg : colors.text, fontFamily: fonts.medium, fontSize: 14 }}>
        {label}
      </AppText>
    </Pressable>
  );
}
