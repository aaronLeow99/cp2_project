// Who may see the profile (A1.07), after the web's PrivacySettings.
import { View } from "react-native";

import { useTheme } from "../../../l0-foundations";
import { AppText } from "../../../l1-controls";
import { OptionRow } from "../../../l2-compositions";
import { SettingsPage } from "../../../l4-features/settings/SettingsPage";
import { useAppTranslation } from "../../../lib/i18n";

const CHOICES = ["everyone", "members", "private"] as const;

export default function PrivacySettingsScreen() {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  return (
    <SettingsPage intro={t("settings:privacy.intro")}>
      {(settings, save) => (
        <View accessibilityRole="radiogroup" accessibilityLabel={t("settings:privacy.visibility")} style={{ gap: space.sm }}>
          <AppText variant="label">{t("settings:privacy.visibility")}</AppText>
          {CHOICES.map((choice) => (
            <OptionRow
              key={choice}
              title={t(`settings:privacy.${choice}`)}
              hint={t(`settings:privacy.${choice}Hint`)}
              selected={settings.profile_visibility === choice}
              busy={save.isPending}
              onPress={() => save.save({ profile_visibility: choice })}
            />
          ))}
        </View>
      )}
    </SettingsPage>
  );
}
