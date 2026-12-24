import { useId } from "react";
import { useAppTranslation } from "../../../lib/i18n";
import type { ReminderOffset } from "../api";

const OFFSETS: ReminderOffset[] = [30, 60, 180];

/** The same choices on the booking and in account defaults. */
export function ReminderChoices({
  title,
  hint,
  selected,
  disabled,
  onChange,
}: {
  title: string;
  hint: string;
  selected: readonly ReminderOffset[];
  disabled: boolean;
  onChange: (offsets: ReminderOffset[]) => void;
}) {
  const { t } = useAppTranslation();
  const hintId = useId();
  return (
    <fieldset
      className="min-w-0 rounded-lg border border-border bg-surface px-3 pb-2"
      aria-describedby={hintId}
      disabled={disabled}
    >
      <legend className="px-1 font-semibold">{title}</legend>
      <p id={hintId} className="text-body text-text-muted">
        {hint}
      </p>
      <div className="flex flex-wrap gap-x-4">
        {OFFSETS.map((offset) => (
          <label key={offset} className="flex min-h-11 items-center gap-2 rounded-sm">
            <input
              type="checkbox"
              className="size-4 shrink-0 accent-text focus-visible:outline-2 focus-visible:outline-ring"
              checked={selected.includes(offset)}
              onChange={(event) =>
                onChange(
                  OFFSETS.filter((value) =>
                    value === offset ? event.target.checked : selected.includes(value),
                  ),
                )
              }
            />
            <span className="text-body">
              {t("notifications:reminders.offset", { minutes: offset })}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
