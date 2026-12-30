import { useOverlay } from "../../../lib/overlay-history";
import { OverlayGuard } from "../../../components/common/OverlayGuard";
import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../../../components/ui/dialog";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import type { Activity } from "../../activities/api";
import { useChangePhoto } from "../hooks/useChangePhoto";

/**
 * From the start on a photo can only be removed and no other one added (ADR 0031), so this asks
 * first. A cancelled activity has none: cancelling removes it.
 */
export function RemovePhoto({ account, activity }: { account: string; activity: Activity }) {
  const { t } = useAppTranslation();
  const change = useChangePhoto(account, activity);
  const dialog = useOverlay({ onClose: () => change.reset() });
  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline">{t("activity:photo.remove")}</Button>
      </DialogTrigger>
      <DialogContent closeLabel={t("common:close")}>
        <OverlayGuard busy={change.isPending} />
        <DialogHeader>
          <DialogTitle>{t("activity:photo.confirm.title")}</DialogTitle>
          <DialogDescription>{t("activity:photo.confirm.hint")}</DialogDescription>
        </DialogHeader>
        {change.isError && (
          <p role="alert" className="text-body text-danger">
            {t(errorKey(change.error, "activity:photo.removeFailed"))}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={change.isPending} onClick={dialog.close}>
            {t("activity:photo.confirm.keep")}
          </Button>
          <Button
            variant="danger"
            loading={change.isPending}
            onClick={() => change.mutate({ photo: null }, { onSuccess: dialog.finish })}
          >
            {t("activity:photo.remove")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
