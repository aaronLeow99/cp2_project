import { Text, type TextProps, type TextStyle } from "react-native";

import { useTheme, type Theme } from "../l0-foundations";

export type TextVariant = "display" | "title" | "heading" | "body" | "muted" | "label" | "error";

function variantStyle({ colors, fonts }: Theme, variant: TextVariant): TextStyle {
  switch (variant) {
    case "display":
      return { color: colors.text, fontFamily: fonts.display, fontSize: 30, lineHeight: 36 };
    case "title":
      return { color: colors.text, fontFamily: fonts.display, fontSize: 24, lineHeight: 30 };
    case "heading":
      return { color: colors.text, fontFamily: fonts.semibold, fontSize: 18, lineHeight: 24 };
    case "label":
      return { color: colors.text, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20 };
    case "muted":
      return { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 };
    case "error":
      return { color: colors.danger, fontFamily: fonts.medium, fontSize: 15, lineHeight: 22 };
    default:
      return { color: colors.text, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 };
  }
}

/** Text in the brand fonts and the active theme's colours. Display and title are headers. */
export function AppText({ variant = "body", style, ...props }: TextProps & { variant?: TextVariant }) {
  const theme = useTheme();
  const header = variant === "display" || variant === "title";
  return (
    <Text
      accessibilityRole={header ? "header" : undefined}
      {...props}
      style={[variantStyle(theme, variant), style]}
    />
  );
}
