// Light, Dark or System (A1.07), after the web's AppearanceSettings: applied at once, and back to the
// previous one if it could not be saved.
import { View } from "react-native";

import { palettes, useTheme } from "../../../l0-foundations";
import { AppText } from "../../../l1-controls";
import { OptionRow } from "../../../l2-compositions";
import { SettingsPage } from "../../../l4-features/settings/SettingsPage";
import { useAppTranslation } from "../../../lib/i18n";
import type { ColorScheme } from "../../../lib/preferences";

const THEMES = [
  { value: "light", schemes: ["light"] },
  { value: "dark", schemes: ["dark"] },
  { value: "system", schemes: ["light", "dark"] },
] as const satisfies readonly { value: string; schemes: readonly ColorScheme[] }[];

/** A small page in a theme's own colours. */
function Preview({ schemes }: { schemes: readonly ColorScheme[] }) {
  const { colors, radius } = useTheme();
  return (
    <View style={{ width: 64, height: 48, flexDirection: "row", borderRadius: radius.xs, borderWidth: 1, borderColor: colors.border, overflow: "hidden" }}>
      {schemes.map((scheme) => (
        <View key={scheme} style={{ flex: 1, gap: 5, padding: 7, backgroundColor: palettes[scheme].bg }}>
          <View style={{ height: 6, width: "65%", borderRadius: 3, backgroundColor: palettes[scheme].text }} />
          <View style={{ height: 6, borderRadius: 3, backgroundColor: palettes[scheme].textMuted }} />
          <View style={{ height: 6, width: "85%", borderRadius: 3, backgroundColor: palettes[scheme].border }} />
        </View>
      ))}
    </View>
  );
}

export default function AppearanceSettingsScreen() {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  return (
    <SettingsPage intro={t("settings:appearance.intro")}>
      {(settings, save) => (
        <View accessibilityRole="radiogroup" accessibilityLabel={t("settings:appearance.theme")} style={{ gap: space.sm }}>
          <AppText variant="label">{t("settings:appearance.theme")}</AppText>
          {THEMES.map(({ value, schemes }) => (
            <OptionRow
              key={value}
              title={t(`settings:appearance.${value}`)}
              hint={value === "system" ? t("settings:appearance.systemHint") : undefined}
              selected={settings.theme === value}
              busy={save.isPending}
              leading={<Preview schemes={schemes} />}
              onPress={() => save.save({ theme: value })}
            />
          ))}
        </View>
      )}
    </SettingsPage>
  );
}
