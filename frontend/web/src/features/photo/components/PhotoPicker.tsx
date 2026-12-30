import { ImagePlus } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { ActivityPhoto } from "../../../components/common/ActivityPhoto";
import { LEVELS } from "../../../components/common/level-visual";
import { useOverlay } from "../../../lib/overlay-history";
import { Button } from "../../../components/ui/button";
import { cn } from "../../../lib/cn";
import { useAppTranslation, type TranslationKey } from "../../../lib/i18n";
import { isSupportedImage } from "../../../lib/photo";
import type { Activity } from "../../activities/api";
import type { CropDialog } from "./CropDialog";

/** Of the original, in MB. What is cut from it is far below the server's own limit. */
const LIMIT = 20;

/**
 * The place where a host adds, replaces or removes an activity's photo (ui-spec 7.2), on Manage and
 * on Create. It checks the file and lets the host cut it; what happens with the part is the page's.
 */
export function PhotoPicker({
  photo,
  seed,
  level,
  icon,
  hint,
  note,
  action,
  locked = false,
  busy = false,
  removing = false,
  failure,
  cropFailure,
  onStart,
  onSave,
  onCropClose,
  onRemove,
}: {
  /** The address of the photo that shows; without one the star cluster shows. */
  photo: string | null | undefined;
  /** The activity's id. */
  seed: string;
  level: Activity["level"];
  /** The category's icon, for the pattern when there is no photo. */
  icon: string | undefined;
  hint: TranslationKey;
  /** Something about the photo that is no failure. */
  note?: TranslationKey;
  /** The button that takes the part that was cut. */
  action: TranslationKey;
  /** While the page's other work must not be disturbed. */
  locked?: boolean;
  /** While a photo is being saved or removed. */
  busy?: boolean;
  removing?: boolean;
  /** Why the photo was not removed. */
  failure?: TranslationKey;
  /** Why the part was not saved. The dialog stays open to try again. */
  cropFailure?: TranslationKey;
  /** The host begins again: earlier failures are over. */
  onStart?: () => void;
  /** Answers whether the dialog is done. It never fails. */
  onSave: (photo: Blob) => boolean | Promise<boolean>;
  onCropClose?: () => void;
  onRemove: () => void;
}) {
  const { t } = useAppTranslation();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const chooser = useRef<HTMLButtonElement>(null);
  const message = useRef<HTMLParagraphElement>(null);
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<TranslationKey>();
  const [chosen, setChosen] = useState<{ source: string; Dialog: typeof CropDialog }>();
  const crop = useOverlay({ onClose: onCropClose });
  const source = chosen?.source;
  useEffect(() => {
    if (source) return () => URL.revokeObjectURL(source);
  }, [source]);

  const removable = Boolean(photo) || removing;
  // The pressed button went with the photo. Without this a keyboard starts again at the page's top.
  const pressed = useRef(false);
  useEffect(() => {
    if (removable || !pressed.current) return;
    pressed.current = false;
    if (document.activeElement === document.body) chooser.current?.focus();
  }, [removable]);

  async function choose(file: File) {
    onStart?.();
    pressed.current = false;
    setProblem(undefined);
    if (file.size > LIMIT * 1024 ** 2) return setProblem("activity:photo.tooLarge");
    if (!(await isSupportedImage(file).catch(() => false)))
      return setProblem("activity:photo.wrongKind");
    setOpening(true);
    try {
      const { CropDialog } = await import("./CropDialog");
      setChosen({ source: URL.createObjectURL(file), Dialog: CropDialog });
      crop.show();
    } catch {
      // Its code did not arrive. The page, with what the host has typed, stays as it is. Safari
      // remembers a failed module, so the message also names a reload.
      setProblem("activity:photo.notOpened");
    } finally {
      setOpening(false);
    }
  }

  const shown = problem ?? failure;
  // On a phone it could start behind the bar at the bottom.
  useEffect(() => {
    if (shown) message.current?.scrollIntoView?.({ block: "nearest" });
  }, [shown]);

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="grid gap-4 rounded-lg border border-glass-edge bg-surface p-5 sm:grid-cols-[14rem_minmax(0,1fr)] sm:items-start md:p-6"
    >
      <div
        className={cn(
          "relative aspect-video overflow-hidden rounded-xs border-b-2 border-(--level) bg-sky",
          LEVELS[level].scope,
        )}
      >
        <ActivityPhoto url={photo} seed={seed} icon={icon} />
      </div>
      <div className="flex min-w-0 flex-col items-start gap-3">
        <div className="flex flex-col gap-1">
          <h2 id={`${id}-title`} className="text-h3">
            {t("activity:photo.title")}
          </h2>
          <p id={`${id}-hint`} className="text-body text-text-muted">
            {t(hint, { limit: LIMIT })}
          </p>
        </div>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            // Choosing the same file again is a change too.
            event.currentTarget.value = "";
            if (file) void choose(file);
          }}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            ref={chooser}
            type="button"
            variant="outline"
            aria-describedby={`${id}-hint`}
            loading={opening}
            disabled={locked || busy}
            onClick={() => input.current?.click()}
          >
            <ImagePlus aria-hidden="true" />
            {t(photo ? "activity:photo.replace" : "activity:photo.add")}
          </Button>
          {removable && (
            <Button
              type="button"
              variant="ghost"
              aria-busy={removing}
              aria-disabled={removing || undefined}
              disabled={locked || opening}
              onClick={() => {
                setProblem(undefined);
                if (busy) return;
                pressed.current = true;
                onRemove();
              }}
            >
              {t("activity:photo.remove")}
            </Button>
          )}
        </div>
        {note && !shown && (
          <p role="status" className="text-body text-text">
            {t(note)}
          </p>
        )}
        {shown && (
          <p
            ref={message}
            role="alert"
            className="scroll-mb-24 text-body text-danger md:scroll-mb-4"
          >
            {t(shown, { limit: LIMIT })}
          </p>
        )}
      </div>
      {chosen && (
        <chosen.Dialog
          key={chosen.source}
          overlay={crop}
          source={chosen.source}
          action={action}
          problem={cropFailure}
          onSave={async (part) => {
            if (await onSave(part)) crop.finish();
          }}
          onUnreadable={() => {
            crop.finish();
            setProblem("activity:photo.unusable");
          }}
          returnFocus={() => chooser.current?.focus()}
        />
      )}
    </section>
  );
}
