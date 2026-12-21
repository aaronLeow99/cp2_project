// The active theme (A1.01): the user's saved choice, or the system's light or dark.
import { useColorScheme } from "react-native";

import { resolveScheme } from "../lib/preferences";
import { usePreferences } from "../lib/preferences-store";
import { coverKeys, covers, fonts, palettes, radius, space } from "./tokens";

export { coverKeys, covers, fonts, palettes, radius, space };
export type { Cover, CoverKey } from "./tokens";
export type { Palette } from "./tokens";

export function useTheme() {
  const preference = usePreferences((state) => state.theme);
  const scheme = resolveScheme(preference, useColorScheme());
  return { scheme, colors: palettes[scheme], covers: covers[scheme], fonts, radius, space };
}

export type Theme = ReturnType<typeof useTheme>;
