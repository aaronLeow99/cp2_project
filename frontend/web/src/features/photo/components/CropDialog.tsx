import { useEffect, useRef, useState } from "react";
import type { Overlay } from "../../../lib/overlay-history";
import { ImageCropper } from "../../../components/common/ImageCropper";
import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import { useAppTranslation, type TranslationKey } from "../../../lib/i18n";
import { ACTIVITY_PHOTO, cutImage, type PhotoArea } from "../../../lib/photo";
import "../../profile/components/editor.css";

/**
 * The part of a chosen photo that shows on the activity (ui-spec 7.2). Only that part is handed on,
 * at most 1600×900. It stays open, with the part as it was chosen, until that was taken or the host
 * gives up. Loaded on demand, because of the cropper.
 */
export function CropDialog({
  overlay,
  source,
  action,
  problem,
  onSave,
  onUnreadable,
  returnFocus,
}: {
  overlay: Overlay<void>;
  /** The address of the chosen file in this browser. */
  source: string;
  /** What its button says: the part is saved at once, or kept for later. */
  action: TranslationKey;
  /** Why the last try did not save it. */
  problem: TranslationKey | undefined;
  /** The dialog is busy until this is done. It never fails: what went wrong comes as `problem`. */
  onSave: (photo: Blob) => Promise<void>;
  /** The browser cannot open the file. */
  onUnreadable: () => void;
  returnFocus: () => void;
}) {
  const { t } = useAppTranslation();
  const { open } = overlay;
  const [area, setArea] = useState<PhotoArea>();
  const [busy, setBusy] = useState(false);
  const wanted = useRef(open);
  useEffect(() => {
    wanted.current = open;
    return () => {
      wanted.current = false;
    };
  }, [open]);

  async function save() {
    if (!area || busy) return;
    setBusy(true);
    const photo = await cutImage(source, area, ACTIVITY_PHOTO, "image/jpeg").catch(() => null);
    // A large photo takes a moment to cut. Nothing is sent when the host has given up meanwhile.
    if (wanted.current) {
      if (photo) await onSave(photo);
      else onUnreadable();
    }
    setBusy(false);
  }

  return (
    <Dialog open={overlay.open} onOpenChange={overlay.onOpenChange}>
      <DialogContent
        cssScrollLock
        closeLabel={t("common:close")}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
        className="max-h-[calc(100dvh-2rem)] max-w-xl overflow-y-auto data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in"
      >
        <DialogHeader>
          <DialogTitle>{t("activity:photo.crop.title")}</DialogTitle>
          <DialogDescription>{t("activity:photo.crop.hint")}</DialogDescription>
        </DialogHeader>
        <ImageCropper
          image={source}
          aspect={16 / 9}
          className="aspect-video"
          label={t("activity:photo.crop.area")}
          zoomLabel={t("activity:photo.crop.zoom")}
          onArea={setArea}
          onUnreadable={onUnreadable}
        />
        {problem && !busy && (
          <p role="alert" className="text-body text-danger">
            {t(problem)}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={overlay.close}>
            {t("activity:photo.crop.cancel")}
          </Button>
          <Button
            aria-busy={busy}
            aria-disabled={busy || !area || undefined}
            onClick={() => void save()}
          >
            {t(action)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
