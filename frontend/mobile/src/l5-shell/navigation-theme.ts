// Header and tab bar colours for expo-router's navigators, from the active theme.
import type { Theme } from "../l0-foundations";

export function headerOptions({ colors, fonts }: Theme) {
  return {
    headerStyle: { backgroundColor: colors.surface },
    headerTintColor: colors.text,
    headerTitleStyle: { fontFamily: fonts.semibold },
    headerShadowVisible: false,
    contentStyle: { backgroundColor: colors.bg },
  };
}
