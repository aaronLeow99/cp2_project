import { ArrowRight } from "lucide-react";
import { useRef, useState, type ComponentProps, type FormEvent, type KeyboardEvent } from "react";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import { useMediaQuery } from "../useMediaQuery";
import { PollDialog } from "./PollDialog";

export const MAX_LENGTH = 1_000;

/** A phone's layout, or a device used by touch first. */
const PHONE = "(width < 48rem), (pointer: coarse)";

/**
 * The message box: Enter sends, Shift+Enter starts a new line (not while an input method is
 * composing). On a phone Enter starts a new line and only the button sends (ui-spec 7.2). The text is cleared when it is handed over; a failed send stays in the room as a
 * pending bubble with Retry.
 */
export function Composer({
  onSend,
  poll,
}: {
  onSend: (body: string) => void;
  /** Where "start a poll" goes: the activity's start (for the deadline presets) and the request. */
  poll?: ComponentProps<typeof PollDialog>;
}) {
  const { t } = useAppTranslation();
  const [value, setValue] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const phone = useMediaQuery(PHONE);
  const body = value.trim();

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!body) return;
    onSend(body);
    setValue("");
    field.current?.focus();
    if (field.current) field.current.style.height = "auto";
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (phone || event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  }

  return (
    <div className="border-t border-border bg-surface px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <form onSubmit={submit} className="flex items-end gap-2">
        {poll && <PollDialog {...poll} />}
        <textarea
          ref={field}
          rows={1}
          value={value}
          maxLength={MAX_LENGTH}
          enterKeyHint={phone ? "enter" : "send"}
          aria-label={t("chat:room.messageLabel")}
          placeholder={t("chat:room.placeholder")}
          onKeyDown={onKeyDown}
          onChange={(event) => {
            setValue(event.target.value);
            event.target.style.height = "auto";
            event.target.style.height = `${Math.min(event.target.scrollHeight, 120)}px`;
          }}
          // 16 px on a phone: a smaller size makes iOS zoom the page when the field takes focus.
          className="max-h-30 min-h-12 min-w-0 flex-1 resize-none rounded-xl border border-input bg-surface px-4 py-3 text-body text-text placeholder:text-text-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring md:min-h-11 md:py-2.5"
        />
        <button
          type="submit"
          disabled={!body}
          aria-label={t("chat:room.send")}
          className={cn(
            "pressable inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-primary text-primary-fg shadow-control hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:size-11",
            "disabled:pointer-events-none disabled:opacity-50",
          )}
        >
          <ArrowRight aria-hidden="true" className="size-5" />
        </button>
      </form>
      {!phone && <p className="mt-2 px-1 text-small text-text-muted">{t("chat:room.help")}</p>}
    </div>
  );
}
