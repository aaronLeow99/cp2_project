import type { Overlay } from "../../../lib/overlay-history";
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
  overlay,
  busy,
  onConfirm,
  returnFocus,
}: {
  overlay: Overlay<Confirm>;
  busy: boolean;
  onConfirm: (kind: Confirm) => void;
  returnFocus: () => void;
}) {
  const { t } = useAppTranslation();
  const shown = overlay.data ?? "leave";
  return (
    <Dialog open={overlay.open} onOpenChange={overlay.onOpenChange}>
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
          <Button variant="outline" onClick={overlay.close}>
            {t(`activity:bar.confirm.${shown}.stay`)}
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              overlay.finish();
              onConfirm(shown);
            }}
          >
            {t(`activity:bar.confirm.${shown}.action`)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
