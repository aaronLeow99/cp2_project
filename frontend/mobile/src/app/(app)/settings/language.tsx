// The app's language (A1.07), after the web's LanguageSettings: it changes at once and comes back if
// it could not be saved. Until the user chooses, the phone's language is the one marked.
import { localeNames, type Locale } from "@gatherx/i18n/metadata";
import { View } from "react-native";

import { useTheme } from "../../../l0-foundations";
import { AppText } from "../../../l1-controls";
import { Notice, OptionRow } from "../../../l2-compositions";
import { SettingsPage } from "../../../l4-features/settings/SettingsPage";
import { useAppTranslation, useLocale } from "../../../lib/i18n";

/** The mark on each choice is never translated. */
const LANGUAGES: readonly { value: Locale; mark: string; key: "en" | "zh" | "ms" }[] = [
  { value: "en", mark: "EN", key: "en" },
  { value: "zh-CN", mark: "文", key: "zh" },
  { value: "ms", mark: "MS", key: "ms" },
];

export default function LanguageSettingsScreen() {
  const { t } = useAppTranslation();
  const shown = useLocale();
  const { colors, radius, space } = useTheme();
  return (
    <SettingsPage intro={t("settings:language.intro")} footer={<Notice message={t("settings:language.timeNote")} />}>
      {(settings, save) => (
        <View accessibilityRole="radiogroup" accessibilityLabel={t("settings:sections.language")} style={{ gap: space.sm }}>
          {LANGUAGES.map(({ value, mark, key }) => (
            <OptionRow
              key={value}
              title={localeNames[value]}
              hint={t(`settings:language.names.${key}`)}
              selected={(settings.locale ?? shown) === value}
              busy={save.isPending}
              leading={
                <View style={{ width: 40, height: 40, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: colors.primarySoft }}>
                  <AppText variant="label" maxFontSizeMultiplier={1.3}>{mark}</AppText>
                </View>
              }
              onPress={() => save.save({ locale: value })}
            />
          ))}
        </View>
      )}
    </SettingsPage>
  );
}
