// Settings: one row per section, each with its own screen (LAYOUT, Android), in the web's order.
import { router } from "expo-router";
import Bell from "lucide-react-native/icons/bell";
import Languages from "lucide-react-native/icons/languages";
import Palette from "lucide-react-native/icons/palette";
import Shield from "lucide-react-native/icons/shield";
import User from "lucide-react-native/icons/user";

import { AppText, Button } from "../../../l1-controls";
import { LinkRow, Screen } from "../../../l2-compositions";
import { VerifyEmailBanner } from "../../../l4-features/auth/VerifyEmailBanner";
import { useAppTranslation } from "../../../lib/i18n";

const SECTIONS = [
  { key: "account", icon: User },
  { key: "appearance", icon: Palette },
  { key: "privacy", icon: Shield },
  { key: "language", icon: Languages },
  { key: "notifications", icon: Bell },
] as const;

export default function SettingsScreen() {
  const { t } = useAppTranslation();
  return (
    <Screen edges={["left", "right", "bottom"]}>
      <VerifyEmailBanner />
      <AppText variant="muted">{t("settings:intro")}</AppText>
      {SECTIONS.map(({ key, icon }) => (
        <LinkRow key={key} icon={icon} title={t(`settings:sections.${key}`)} hint={t(`settings:${key}.intro`)} onPress={() => router.push(`/settings/${key}`)} />
      ))}
      <Button label={t("common:systemStatus")} accessibilityRole="link" onPress={() => router.push("/status")} />
    </Screen>
  );
}
