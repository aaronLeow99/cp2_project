import { useState } from "react";
import { Linking } from "react-native";

import { AppText, Button, Card } from "../../l1-controls";
import { Notice } from "../../l2-compositions";
import { errorKey, type TranslationKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { useMe } from "../auth/use-me";
import { usePush } from "./push-store";
import { turnOnPush } from "./registration";

const PACKAGE = "com.gatherx.app";

/** The app's own page of Android's notification settings, or the app's page when the phone does not have it. */
const openSettings = () =>
  Linking.sendIntent("android.settings.APP_NOTIFICATION_SETTINGS", [{ key: "android.provider.extra.APP_PACKAGE", value: PACKAGE }]).catch(() =>
    Linking.openSettings(),
  );

/** What keeps push from arriving on this phone, and what to do about it. Nothing when it works. */
export function PushOnPhone() {
  const { t } = useAppTranslation();
  const account = useMe().data?.id;
  const { status, canAskAgain } = usePush();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<TranslationKey | null>(null);
  if (status === "unknown" || status === "on") return null;

  async function turnOn() {
    if (pending || !account) return;
    setPending(true);
    setFailure(null);
    try {
      await turnOnPush(account);
    } catch (cause) {
      setFailure(errorKey(cause, "notifications:push.enableFailed"));
    } finally {
      setPending(false);
    }
  }

  const refused = status === "blocked" && !canAskAgain;
  const why = status === "taken" ? "app:push.taken" : (failure ?? "app:push.failed");
  return (
    <Card>
      <AppText variant="card">{t("app:push.offTitle")}</AppText>
      {status === "blocked" ? (
        <>
          <AppText variant="muted">{t("app:push.offBody")}</AppText>
          {refused && <AppText>{t("app:push.howTo")}</AppText>}
        </>
      ) : (
        <Notice tone="error" message={t(why)} />
      )}
      {refused ? (
        <Button label={t("app:push.openSettings")} onPress={() => void openSettings()} />
      ) : (
        <Button label={t(status === "blocked" ? "app:push.turnOn" : "common:retry")} pending={pending} onPress={() => void turnOn()} />
      )}
    </Card>
  );
}
