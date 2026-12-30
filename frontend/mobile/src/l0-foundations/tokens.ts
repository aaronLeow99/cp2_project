// Design tokens for the Android app (A1.01): the light and dark values of the web's
// frontend/web/src/styles/tokens.css (D-32, ui-spec 3.1). tests/mobile/tokens.test.mjs parses that
// file and fails when a value here drifts from it.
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
  /** Links, focus and unread dots, and the start of the aurora (ui-spec 3.1). */
  teal: string;
  /** The end of the aurora. */
  violet: string;
  /** The activity's level and nothing else, the same in both themes. */
  levelAll: string;
  levelBeginner: string;
  levelIntermediate: string;
  levelAdvanced: string;
  onLevel: string;
  /** The generated star placeholder. */
  sky: string;
  skyStar: string;
  /** Attended activities a day on the profile: 0, 1, 2, 3 and 4 or more. */
  heat0: string;
  heat1: string;
  heat2: string;
  heat3: string;
  heat4: string;
  /** Behind sheets. */
  scrim: string;
  /** Tints of the glass bars (M2, M3) and of floating layers (M4). */
  glass: string;
  glassStrong: string;
  glassEdge: string;
  /** Pressed state layer (ui-spec 4.3). */
  pressed: string;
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
  teal: "--teal",
  violet: "--violet",
  levelAll: "--level-all",
  levelBeginner: "--level-beginner",
  levelIntermediate: "--level-intermediate",
  levelAdvanced: "--level-advanced",
  onLevel: "--on-level",
  sky: "--sky",
  skyStar: "--sky-star",
  heat0: "--heat-0",
  heat1: "--heat-1",
  heat2: "--heat-2",
  heat3: "--heat-3",
  heat4: "--heat-4",
  scrim: "--overlay",
  glass: "--glass-bg",
  glassStrong: "--glass-bg-strong",
  glassEdge: "--glass-edge",
  pressed: "--glass-fill-strong",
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
    teal: "#0b6e69",
    violet: "#6a3fd6",
    levelAll: "#f3e7c4",
    levelBeginner: "#ffe98a",
    levelIntermediate: "#ffcb2e",
    levelAdvanced: "#f59e0b",
    onLevel: "#171100",
    sky: "#f1f1ee",
    skyStar: "#3a3936",
    heat0: "#d6d6d6",
    heat1: "#949494",
    heat2: "#6b6b6b",
    heat3: "#404040",
    heat4: "#0b0b0c",
    scrim: "rgb(0 0 0 / 0.4)",
    glass: "rgb(255 255 255 / 0.72)",
    glassStrong: "rgb(255 255 255 / 0.92)",
    glassEdge: "rgb(0 0 0 / 0.08)",
    pressed: "rgb(0 0 0 / 0.1)",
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
    teal: "#6fe3d6",
    violet: "#b9a3ff",
    levelAll: "#f3e7c4",
    levelBeginner: "#ffe98a",
    levelIntermediate: "#ffcb2e",
    levelAdvanced: "#f59e0b",
    onLevel: "#171100",
    sky: "#050505",
    skyStar: "#f4f3ee",
    heat0: "#363636",
    heat1: "#6e6e6e",
    heat2: "#999999",
    heat3: "#c8c8c8",
    heat4: "#f5f3ee",
    scrim: "rgb(0 0 0 / 0.6)",
    glass: "rgb(13 13 14 / 0.72)",
    glassStrong: "rgb(13 13 14 / 0.92)",
    glassEdge: "rgb(255 255 255 / 0.06)",
    pressed: "rgb(255 255 255 / 0.1)",
  },
};

/** Corner radii in dp, from --radius-xs to --radius-xl (ui-spec 3.4). */
export const radius = { xs: 8, sm: 12, md: 16, lg: 20, xl: 28 } as const;

/** Spacing steps in dp (a 4 dp grid). */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** Text and controls on a photo or its placeholder, the same in both themes (ui-spec 7.2). */
export const onPhoto = { text: "#ffffff", shade: "#000000" } as const;

/** Durations in ms (ui-spec 3.7, 3.8). With reduced motion every animation is a `reduced` fade. */
export const motion = {
  press: 100,
  state: 150,
  release: 200,
  photo: 200,
  toast: 250,
  progress: 280,
  sheetIn: 320,
  sheetOut: 200,
  reduced: 100,
  spinnerDelay: 300,
} as const;

/** Cubic Bézier points: `enter` for what enters or responds, `exit` for what leaves. */
export const easing = { enter: [0.2, 0, 0, 1], exit: [0.4, 0, 1, 1] } as const;

/** How a sheet settles when it is let go (ui-spec 3.7, spring.gesture). */
export const gestureSpring = { mass: 1, stiffness: 360, damping: 34 } as const;

/**
 * Font families loaded by fonts.ts. Android picks a face by family name, not by weight, so each
 * weight has its own family; the heaviest is 600 (ui-spec 3.3). Chinese falls back to the system
 * CJK font, as on the web.
 */
export const fonts = {
  regular: "Inter_400Regular",
  medium: "Inter_500Medium",
  semibold: "Inter_600SemiBold",
} as const;
