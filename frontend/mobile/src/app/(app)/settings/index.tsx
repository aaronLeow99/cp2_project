// Settings: one row per section, each with its own screen (LAYOUT, Android). Notifications arrived
// with A1.06; the web's other sections follow with A1.07.
import { router } from "expo-router";
import Bell from "lucide-react-native/icons/bell";

import { Button } from "../../../l1-controls";
import { LinkRow, Screen } from "../../../l2-compositions";
import { VerifyEmailBanner } from "../../../l4-features/auth/VerifyEmailBanner";
import { useAppTranslation } from "../../../lib/i18n";

export default function SettingsScreen() {
  const { t } = useAppTranslation();
  return (
    <Screen>
      <VerifyEmailBanner />
      <LinkRow
        icon={Bell}
        title={t("settings:sections.notifications")}
        hint={t("settings:notifications.intro")}
        onPress={() => router.push("/settings/notifications")}
      />
      <Button label={t("common:systemStatus")} accessibilityRole="link" onPress={() => router.push("/status")} />
    </Screen>
  );
}
