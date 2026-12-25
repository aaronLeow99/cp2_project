import type { Ref } from "react";
import { Text, type TextProps, type TextStyle } from "react-native";

import { useTheme, type Theme } from "../l0-foundations";

/** The type scale of ui-spec 3.3, phone sizes: display, h1, h2, h3, body, label, meta and small. */
export type TextVariant = "display" | "title" | "heading" | "card" | "body" | "label" | "muted" | "small" | "error";

function variantStyle({ colors, fonts }: Theme, variant: TextVariant): TextStyle {
  switch (variant) {
    case "display":
      return { color: colors.text, fontFamily: fonts.semibold, fontSize: 36, lineHeight: 42, letterSpacing: -1 };
    case "title":
      return { color: colors.text, fontFamily: fonts.semibold, fontSize: 27, lineHeight: 34, letterSpacing: -0.6 };
    case "heading":
      return { color: colors.text, fontFamily: fonts.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.4 };
    case "card":
      return { color: colors.text, fontFamily: fonts.semibold, fontSize: 17, lineHeight: 24 };
    case "label":
      return { color: colors.text, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20 };
    case "muted":
      return { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 };
    case "small":
      return { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 16 };
    case "error":
      return { color: colors.danger, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 };
    default:
      return { color: colors.text, fontFamily: fonts.regular, fontSize: 16, lineHeight: 24 };
  }
}

/** Text in the brand font and the active theme's colours. Display, title and heading are headers. */
export function AppText({ variant = "body", style, ...props }: TextProps & { variant?: TextVariant; ref?: Ref<Text> }) {
  const theme = useTheme();
  const header = variant === "display" || variant === "title" || variant === "heading";
  return <Text accessibilityRole={header ? "header" : undefined} {...props} style={[variantStyle(theme, variant), style]} />;
}
