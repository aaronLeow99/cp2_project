// The active theme (A1.01): the user's saved choice, or the system's light or dark.
import { useColorScheme } from "react-native";

import { resolveScheme } from "../lib/preferences";
import { usePreferences } from "../lib/preferences-store";
import { easing, fonts, gestureSpring, motion, onPhoto, palettes, radius, space } from "./tokens";

export { easing, fonts, gestureSpring, motion, onPhoto, palettes, radius, space };
export type { Palette } from "./tokens";

export function useTheme() {
  const preference = usePreferences((state) => state.theme);
  const scheme = resolveScheme(preference, useColorScheme());
  return { scheme, colors: palettes[scheme], fonts, radius, space };
}

export type Theme = ReturnType<typeof useTheme>;
