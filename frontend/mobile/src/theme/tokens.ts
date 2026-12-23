// Design tokens for the Android app (A1.01): the light and dark values of the web's
// frontend/web/src/styles/tokens.css (D-32, ui-spec 3.1). tests/mobile/tokens.test.mjs parses that
// file and fails when a value here drifts from it. Glass blur is not used on Android yet.
import type { ColorScheme } from "../lib/preferences";

export type Palette = {
  bg: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  input: string;
  text: string;
  textMuted: string;
  primary: string;
  primaryFg: string;
  primarySoft: string;
  primaryHover: string;
  success: string;
  warning: string;
  danger: string;
  dangerHover: string;
};

/** Each palette key and the CSS custom property it mirrors. */
export const cssNames: Record<keyof Palette, string> = {
  bg: "--bg",
  surface: "--surface",
  surfaceMuted: "--surface-muted",
  border: "--border",
  input: "--input",
  text: "--text",
  textMuted: "--text-muted",
  primary: "--primary",
  primaryFg: "--primary-fg",
  primarySoft: "--primary-soft",
  primaryHover: "--primary-hover",
  success: "--success",
  warning: "--warning",
  danger: "--danger",
  dangerHover: "--danger-hover",
};

export const palettes: Record<ColorScheme, Palette> = {
  light: {
    bg: "#f4f4f2",
    surface: "#ffffff",
    surfaceMuted: "#e9e9e6",
    border: "#cbcac6",
    input: "#7f7d78",
    text: "#0b0b0c",
    textMuted: "#5a5955",
    primary: "#0b0b0c",
    primaryFg: "#ffffff",
    primarySoft: "#e9e9e6",
    primaryHover: "#1f1f1f",
    success: "#2e6b12",
    warning: "#a03c00",
    danger: "#b3263a",
    dangerHover: "#a52335",
  },
  dark: {
    bg: "#000000",
    surface: "#0d0d0e",
    surfaceMuted: "#19191b",
    border: "#343437",
    input: "#74726d",
    text: "#f5f3ee",
    textMuted: "#a9a7a2",
    primary: "#f5f3ee",
    primaryFg: "#000000",
    primarySoft: "#19191b",
    primaryHover: "#e1e0db",
    success: "#8fd96f",
    warning: "#ff9a5c",
    danger: "#ff8a8a",
    dangerHover: "#ff9393",
  },
};

/** Corner radii in dp, from --radius-xs to --radius-xl (ui-spec 3.4). */
export const radius = { xs: 8, sm: 12, md: 16, lg: 20, xl: 28 } as const;

/** Spacing steps in dp (a 4 dp grid). */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/**
 * Font families loaded by theme/fonts.ts. Android picks a face by family name, not by weight, so
 * each weight has its own family. Chinese falls back to the system CJK font, as on the web.
 */
export const fonts = {
  regular: "Inter_400Regular",
  medium: "Inter_500Medium",
  semibold: "Inter_600SemiBold",
  bold: "Inter_700Bold",
  displayMedium: "SpaceGrotesk_500Medium",
  display: "SpaceGrotesk_700Bold",
} as const;
