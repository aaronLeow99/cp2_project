import type { Ref } from "react";
import { TextInput, View, type TextInputProps } from "react-native";

import { useTheme } from "../l0-foundations";
import { AppText } from "../l1-controls/AppText";

type Props = Omit<TextInputProps, "style" | "placeholderTextColor"> & {
  label: string;
  hint?: string;
  error?: string;
  /** Lets a form move to the field that needs fixing. */
  ref?: Ref<TextInput>;
};

/** A labelled input; the label is also its accessible name. */
export function TextField({ label, hint, error, editable = true, ...props }: Props) {
  const { colors, fonts, radius, space } = useTheme();
  return (
    <View style={{ gap: space.xs, flexGrow: 1, flexBasis: 120 }}>
      <AppText variant="label">{label}</AppText>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={hint}
        editable={editable}
        placeholderTextColor={colors.textMuted}
        cursorColor={colors.text}
        {...props}
        style={{
          minHeight: props.multiline ? 104 : 48,
          paddingHorizontal: space.lg,
          paddingVertical: props.multiline ? space.md : 0,
          textAlignVertical: props.multiline ? "top" : "center",
          borderRadius: props.multiline ? radius.md : 24,
          borderWidth: 1,
          borderColor: error ? colors.danger : colors.input,
          backgroundColor: colors.surface,
          color: colors.text,
          fontFamily: fonts.regular,
          fontSize: 16,
          opacity: editable ? 1 : 0.38,
        }}
      />
      {hint !== undefined && <AppText variant="muted">{hint}</AppText>}
      {error !== undefined && error !== "" && <AppText variant="error">{error}</AppText>}
    </View>
  );
}
