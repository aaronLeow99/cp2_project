import { ConfirmSheet } from "../../l2-compositions";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { useChangePhoto } from "./use-change-photo";

/**
 * From the start on a photo can only be removed and no other one added (ADR 0031), so this asks first. A cancelled
 * activity has none: cancelling removes it.
 */
export function RemovePhotoSheet({ visible, activity, onClose }: { visible: boolean; activity: Activity; onClose: () => void }) {
  const { t } = useAppTranslation();
  const change = useChangePhoto(activity, visible);
  return (
    <ConfirmSheet
      visible={visible}
      title={t("activity:photo.confirm.title")}
      body={t("activity:photo.confirm.hint")}
      problem={change.isError ? t(errorKey(change.error, "activity:photo.removeFailed")) : undefined}
      action={t("activity:photo.remove")}
      stay={t("activity:photo.confirm.keep")}
      pending={change.isPending}
      onStay={() => {
        change.reset();
        onClose();
      }}
      onConfirm={() => change.mutate(null, { onSuccess: onClose })}
    />
  );
}
