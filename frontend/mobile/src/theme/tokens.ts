// Design tokens for the Android app (A1.01): the light and dark values of the web's
// frontend/web/src/styles/tokens.css (D-14, Refined Mono). tests/mobile/tokens.test.mjs parses that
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
    bg: "#f5f5f5",
    surface: "#ffffff",
    surfaceMuted: "#ececec",
    border: "#d4d4d4",
    input: "#767676",
    text: "#111111",
    textMuted: "#595959",
    primary: "#111111",
    primaryFg: "#ffffff",
    primarySoft: "#e8e8e8",
    primaryHover: "#333333",
    success: "#166534",
    warning: "#92400e",
    danger: "#b91c1c",
    dangerHover: "#991b1b",
  },
  dark: {
    bg: "#0a0a0a",
    surface: "#171717",
    surfaceMuted: "#222222",
    border: "#383838",
    input: "#8a8a8a",
    text: "#f2f2f2",
    textMuted: "#a3a3a3",
    primary: "#f2f2f2",
    primaryFg: "#111111",
    primarySoft: "#2a2a2a",
    primaryHover: "#cfcfcf",
    success: "#4ade80",
    warning: "#fbbf24",
    danger: "#f87171",
    dangerHover: "#fca5a5",
  },
};

/** Category cover tints, keyed by `categories.cover_color_key` (the web's `--cover-*` tokens). */
export const coverKeys = ["orange", "green", "violet", "teal", "slate", "rose", "blue", "amber"] as const;
export type CoverKey = (typeof coverKeys)[number];
export type Cover = { bg: string; fg: string };
export const covers: Record<ColorScheme, Record<CoverKey, Cover>> = {
  light: {
    orange: { bg: "#f0e4d8", fg: "#52392a" },
    green: { bg: "#dfe8dc", fg: "#34482f" },
    violet: { bg: "#e6e1ef", fg: "#443a5e" },
    teal: { bg: "#d9e8e6", fg: "#2a4745" },
    slate: { bg: "#e4e6e9", fg: "#363c45" },
    rose: { bg: "#f0dfe1", fg: "#5a3640" },
    blue: { bg: "#dde6f0", fg: "#2e4562" },
    amber: { bg: "#efe8d2", fg: "#54461f" },
  },
  dark: {
    orange: { bg: "#33291f", fg: "#e8d5c0" },
    green: { bg: "#222e22", fg: "#c8dcc8" },
    violet: { bg: "#2b2638", fg: "#d8d0ea" },
    teal: { bg: "#1f3030", fg: "#c2deda" },
    slate: { bg: "#2a2c30", fg: "#d4d8de" },
    rose: { bg: "#35242a", fg: "#ebd0d6" },
    blue: { bg: "#202c3c", fg: "#c6d8ee" },
    amber: { bg: "#332d1b", fg: "#e8dcb4" },
  },
};

/** Corner radii in dp, from --radius-sm to --radius-2xl. */
export const radius = { sm: 8, md: 12, lg: 16, xl: 24, xxl: 28 } as const;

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
