// Account (A1.10, ui-spec 11): one row per thing to change, each with its own screen. The location and the
// pictures are on Edit profile; the browse region is at the top of Home and Explore (ADR 0027).
import { router } from "expo-router";
import IdCard from "lucide-react-native/icons/id-card";
import KeyRound from "lucide-react-native/icons/key-round";
import Trash2 from "lucide-react-native/icons/trash-2";

import { LinkRow, Screen } from "../../../l2-compositions";
import { useAppTranslation } from "../../../lib/i18n";

export default function AccountSettingsScreen() {
  const { t } = useAppTranslation();
  return (
    <Screen edges={["left", "right", "bottom"]}>
      <LinkRow icon={IdCard} title={t("settings:account.info")} hint={t("app:account.infoHint")} onPress={() => router.push("/settings/account-information")} />
      <LinkRow icon={KeyRound} title={t("app:account.password")} hint={t("app:account.passwordHint")} onPress={() => router.push("/settings/change-password")} />
      <LinkRow icon={Trash2} title={t("settings:delete.title")} hint={t("settings:delete.hint")} onPress={() => router.push("/settings/delete-account")} />
    </Screen>
  );
}
