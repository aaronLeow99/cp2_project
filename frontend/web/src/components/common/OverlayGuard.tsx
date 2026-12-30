import { useEffect, useRef } from "react";
import { useBlocker } from "react-router";
import { useAppTranslation } from "../../lib/i18n";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { isClosing, stayOpen } from "../../lib/overlay-history";

/**
 * Belongs in the content of a window opened with `useOverlay`. While it is `busy` nothing closes the
 * window. With unsaved input (`dirty`) every way to close it asks first (ui-spec 6.1). The router
 * has one guard at a time, so only the window on top has one.
 */
export function OverlayGuard({ dirty = false, busy = false }: { dirty?: boolean; busy?: boolean }) {
  const { t } = useAppTranslation();
  /** Back was pressed at the question: that is "Keep editing". */
  const again = useRef(false);
  const asking = useRef(false);
  const blocker = useBlocker(({ historyAction }) => {
    if (!(dirty || busy) || !isClosing(historyAction)) return false;
    again.current = asking.current;
    return true;
  });
  const blocked = blocker.state === "blocked";
  useEffect(() => {
    asking.current = blocked;
    if (!blocked) return;
    stayOpen();
    // Also when the work ended or the text was taken back while the question was open.
    if (busy || again.current) blocker.reset();
  }, [blocked, blocker, busy]);

  return (
    <Dialog
      open={blocked && !busy}
      onOpenChange={(open) => {
        if (!open && blocked) blocker.reset();
      }}
    >
      <DialogContent closeLabel={t("common:close")} cssScrollLock role="alertdialog">
        <DialogHeader>
          <DialogTitle>{t("common:unsaved.title")}</DialogTitle>
          <DialogDescription>{t("common:unsaved.body")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => blocked && blocker.reset()}>
            {t("common:unsaved.keep")}
          </Button>
          <Button variant="danger" onClick={() => blocked && blocker.proceed()}>
            {t("common:unsaved.discard")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
