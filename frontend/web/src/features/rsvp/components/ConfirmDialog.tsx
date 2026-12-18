import { useState } from "react";
import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import { useAppTranslation } from "../../../lib/i18n";

export type Confirm = "leave" | "decline";

/**
 * "Leave this activity?" and "Decline this spot?": both cannot be undone, so nothing is sent until
 * confirmed. The body lists only consequences that exist today (ui-spec: confirm dialog listing
 * consequences). Closing returns focus to the button that opened it.
 */
export function ConfirmDialog({
  kind,
  busy,
  onCancel,
  onConfirm,
  returnFocus,
}: {
  kind: Confirm | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (kind: Confirm) => void;
  returnFocus: () => void;
}) {
  const { t } = useAppTranslation();
  // Keep the last kind while the dialog closes, so its text does not change mid-animation.
  const [shown, setShown] = useState<Confirm>("leave");
  if (kind && kind !== shown) setShown(kind);
  return (
    <Dialog open={kind !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent
        closeLabel={t("common:close")}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t(`activity:bar.confirm.${shown}.title`)}</DialogTitle>
          <DialogDescription>{t(`activity:bar.confirm.${shown}.body`)}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            {t(`activity:bar.confirm.${shown}.stay`)}
          </Button>
          <Button variant="danger" disabled={busy} onClick={() => onConfirm(shown)}>
            {t(`activity:bar.confirm.${shown}.action`)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
