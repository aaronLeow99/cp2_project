// Cancel an activity (A1.04), after the web's CancelActivity: a reason everyone reads, and after the
// start also a confirmation that it did not take place. Give it a new `key` for each opening.
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { AppText, Button } from "../../l1-controls";
import { CheckRow, Notice, Sheet, TextField } from "../../l2-compositions";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { notify } from "../../lib/toast-store";
import { cancelActivity, useRefreshManaged } from "./api";

export function CancelSheet({ visible, activity, afterStart, onClose }: { visible: boolean; activity: Activity; afterStart: boolean; onClose: () => void }) {
  const { t } = useAppTranslation();
  const refresh = useRefreshManaged(activity.id);
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const cancel = useMutation({
    mutationFn: () => cancelActivity(activity.id, { version: activity.version, reason: reason.trim(), no_activity_held: afterStart && confirmed }),
    onSuccess: () => {
      onClose();
      notify("success", t("activity:manage.cancelled"));
    },
    onSettled: refresh,
  });
  const ready = reason.trim() !== "" && (!afterStart || confirmed);
  return (
    <Sheet
      visible={visible}
      title={t("activity:manage.cancelActivity")}
      onClose={() => !cancel.isPending && onClose()}
      closeLabel={t("activity:manage.keepActivity")}
      footer={<Button variant="danger" label={t("activity:manage.cancelForAll")} disabled={!ready} pending={cancel.isPending} onPress={() => cancel.mutate()} />}
    >
      <AppText>{t(afterStart ? "activity:manage.cancelAfter" : "activity:manage.cancelBefore")}</AppText>
      <TextField label={t("activity:manage.reason")} value={reason} onChangeText={setReason} maxLength={300} multiline editable={!cancel.isPending} />
      {afterStart && <CheckRow label={t("activity:manage.didNotTakePlace")} checked={confirmed} onPress={() => setConfirmed(!confirmed)} />}
      <Notice tone="error" message={cancel.isError ? t(errorKey(cancel.error, "activity:manage.failed")) : ""} />
    </Sheet>
  );
}
