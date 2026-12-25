import Search from "lucide-react-native/icons/search";
import X from "lucide-react-native/icons/x";
import { createElement, useEffect, useRef } from "react";
import { TextInput, View } from "react-native";

import { motion, useTheme } from "../l0-foundations";
import { IconButton } from "../l1-controls";

type Props = {
  label: string;
  placeholder: string;
  clearLabel: string;
  value: string;
  onChange: (text: string) => void;
  /** Runs on the keyboard's search key, never while a word is being composed. */
  onSubmit?: () => void;
  onClear: () => void;
  maxLength?: number;
  /** The cursor starts here: the search is what the sheet was opened for. */
  autoFocus?: boolean;
  /** The text can become a name, so words may start with a capital. */
  autoCapitalize?: "none" | "words";
};

/** A single-line search pill: icon, input and a clear button (ui-spec 6.2). */
export function SearchField({ label, placeholder, clearLabel, value, onChange, onSubmit, onClear, maxLength, autoFocus, autoCapitalize = "none" }: Props) {
  const { colors, fonts, space } = useTheme();
  const input = useRef<TextInput>(null);
  useEffect(() => {
    if (!autoFocus) return;
    // While the sheet is still opening, Android would give the cursor but not the keyboard.
    const timer = setTimeout(() => input.current?.focus(), motion.sheetIn);
    return () => clearTimeout(timer);
  }, [autoFocus]);
  return (
    <View
      style={{
        flex: 1,
        height: 48,
        flexDirection: "row",
        alignItems: "center",
        paddingLeft: space.lg,
        borderRadius: 24,
        borderWidth: 1,
        borderColor: colors.input,
        backgroundColor: colors.surface,
      }}
    >
      {createElement(Search, { size: 20, strokeWidth: 1.75, color: colors.textMuted })}
      <TextInput
        ref={input}
        accessibilityLabel={label}
        accessibilityRole="search"
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        cursorColor={colors.text}
        value={value}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        returnKeyType="search"
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        maxLength={maxLength}
        style={{ flex: 1, height: 48, paddingHorizontal: space.sm, color: colors.text, fontFamily: fonts.regular, fontSize: 16 }}
      />
      {value !== "" && (
        <IconButton accessibilityLabel={clearLabel} onPress={onClear}>
          {createElement(X, { size: 20, strokeWidth: 1.75, color: colors.text })}
        </IconButton>
      )}
    </View>
  );
}
