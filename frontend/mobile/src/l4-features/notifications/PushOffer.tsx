import { useState } from "react";

import { AppText, Button } from "../../l1-controls";
import { Notice, Sheet } from "../../l2-compositions";
import { errorKey, type TranslationKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { notify } from "../../lib/toast-store";
import { useMe } from "../auth/use-me";
import { useActivitySheet } from "../discovery/activity-sheet";
import { usePush } from "./push-store";
import { turnOnPush } from "./registration";

/**
 * Says what push is for before Android asks, once per phone: after the first place or waitlist, when it is of use
 * (owner, 2026-12-27). "Not now" is final here; Settings has the same button.
 */
export function PushOffer() {
  const { t } = useAppTranslation();
  const account = useMe().data?.id;
  const offered = usePush((state) => state.offered);
  // One sheet at a time: it waits until the activity's sheet is closed.
  const covered = useActivitySheet((state) => state.open);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<TranslationKey | null>(null);
  const close = () => {
    setFailure(null);
    usePush.setState({ offered: false });
  };

  async function turnOn() {
    if (pending || !account) return;
    setPending(true);
    setFailure(null);
    try {
      if (await turnOnPush(account)) notify("success", t("app:push.on"));
      close();
    } catch (cause) {
      setFailure(errorKey(cause, "notifications:push.enableFailed"));
    } finally {
      setPending(false);
    }
  }

  return (
    <Sheet
      visible={offered && !covered}
      title={t("app:push.offerTitle")}
      closeLabel={t("notifications:popup.close")}
      onClose={close}
      footer={<Button variant="primary" label={t("app:push.turnOn")} pending={pending} onPress={() => void turnOn()} />}
    >
      <AppText>{t("app:push.offerBody")}</AppText>
      <AppText variant="muted">{t("app:push.offerPrivacy")}</AppText>
      <Notice tone="error" message={failure ? t(failure) : ""} />
    </Sheet>
  );
}
