import { useEffect, useId, useRef, useState } from "react";
import { LevelBadge } from "../../../components/common/LevelBadge";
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
import {
  levelMismatch,
  RSVP_LEVELS,
  type ActivityLevel,
  type RsvpLevel,
} from "../../activities/activity-facts";

/** What the dialog's confirm button does: join, join the waitlist, or save a changed level. */
export type LevelDialogMode = "join" | "waitlist" | "change";

/**
 * LevelPicker (ui-spec 7.2, ADR 0026 decision 4): the participant's own level, asked before joining or entering the waitlist where the category asks for one, and
 * changeable until the start. Pre-filled with their last level in the category. A level that
 * differs from the activity's shows a note and never blocks the confirm button. Only the
 * participant and the host see it.
 */
export function LevelDialog({
  mode,
  activityLevel,
  initial,
  busy,
  onCancel,
  onConfirm,
  returnFocus,
}: {
  /** Null while closed. */
  mode: LevelDialogMode | null;
  activityLevel: ActivityLevel;
  initial: RsvpLevel | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (level: RsvpLevel) => void;
  returnFocus: () => void;
}) {
  const { t } = useAppTranslation();
  // Keep the last mode while the dialog closes, so its text does not change mid-animation.
  const [shown, setShown] = useState<LevelDialogMode>("join");
  if (mode && mode !== shown) setShown(mode);
  return (
    <Dialog open={mode !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent
        closeLabel={t("common:close")}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        {/* A fresh choice on each open, from the latest pre-fill. */}
        {mode && (
          <LevelForm
            key={`${mode}-${initial}`}
            mode={shown}
            activityLevel={activityLevel}
            initial={initial}
            busy={busy}
            onCancel={onCancel}
            onConfirm={onConfirm}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The same choice inside a dialog that is already open: it takes the place of that content. */
export function LevelStep(props: Parameters<typeof LevelForm>[0]) {
  const step = useRef<HTMLDivElement>(null);
  useEffect(() => step.current?.focus(), []);
  return (
    <div
      ref={step}
      tabIndex={-1}
      className="min-h-0 overflow-y-auto overscroll-contain p-6 focus:outline-none max-md:pt-10"
    >
      <LevelForm {...props} />
    </div>
  );
}

function LevelForm({
  mode,
  activityLevel,
  initial,
  busy,
  onCancel,
  onConfirm,
}: {
  mode: LevelDialogMode;
  activityLevel: ActivityLevel;
  initial: RsvpLevel | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (level: RsvpLevel) => void;
}) {
  const { t } = useAppTranslation();
  const id = useId();
  const [level, setLevel] = useState<RsvpLevel | null>(initial);
  const [tried, setTried] = useState(false);
  const mismatch = levelMismatch(activityLevel, level);
  const confirmLabel =
    mode === "change"
      ? t("activity:levelPicker.save")
      : mode === "waitlist"
        ? t("activity:bar.joinWaitlist")
        : t("activity:bar.join");
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        if (level === null) {
          setTried(true);
          return;
        }
        onConfirm(level);
      }}
    >
      <DialogHeader>
        <DialogTitle>
          {t(
            mode === "change"
              ? "activity:levelPicker.changeTitle"
              : "activity:levelPicker.joinTitle",
          )}
        </DialogTitle>
        <DialogDescription>{t("activity:levelPicker.body")}</DialogDescription>
      </DialogHeader>
      <p className="flex flex-wrap items-center gap-2 text-label">
        {t("activity:levelPicker.activity")} <LevelBadge level={activityLevel} />
      </p>
      <fieldset className="min-w-0" aria-describedby={tried && !level ? `${id}-error` : undefined}>
        <legend className="mb-2 text-label font-semibold">
          {t("activity:levelPicker.joinTitle")}
        </legend>
        <div className="grid gap-2">
          {RSVP_LEVELS.map((choice) => (
            <label
              key={choice}
              className="flex min-h-11 items-center gap-3 rounded-md border border-border px-3 has-checked:border-text has-checked:bg-surface-muted"
            >
              <input
                type="radio"
                name={id}
                value={choice}
                checked={level === choice}
                onChange={() => setLevel(choice)}
                className="size-4 shrink-0 accent-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              />
              <LevelBadge level={choice} />
            </label>
          ))}
        </div>
        {/* Polite and always present: the note follows the choice without moving focus. */}
        <p aria-live="polite" className="mt-3 text-body text-text-muted">
          {mismatch &&
            t("activity:levelPicker.mismatch", { level: t(`common:levels.${activityLevel}`) })}
        </p>
      </fieldset>
      {tried && !level && (
        <p id={`${id}-error`} role="alert" className="text-body text-danger">
          {t("activity:levelPicker.choose")}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t("activity:levelPicker.cancel")}
        </Button>
        <Button type="submit" aria-disabled={busy || undefined} aria-busy={busy}>
          {confirmLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}
