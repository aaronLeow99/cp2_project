import { Mail } from "lucide-react";
import { useId } from "react";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import { useSaveSettings } from "../api";
import { SettingsSection, WithSettings } from "./SettingsSection";

/**
 * The email switch (T-W5.01, ADR 0022). It stops only the booking confirmation email: offers,
 * cancellations, removal by the host, schedule or place changes and reminders are always sent, and
 * the note says so. It changes at once and is saved; rolled back if the save fails.
 */
export function NotificationSettings() {
  const { t } = useAppTranslation();
  const save = useSaveSettings();
  const labelId = useId();
  const hintId = useId();
  const errorId = useId();
  return (
    <SettingsSection
      title={t("settings:sections.notifications")}
      intro={t("settings:notifications.intro")}
    >
      <WithSettings>
        {(settings) => {
          const on = settings.email_notifications;
          return (
            <div className="flex items-center gap-3 rounded-lg border border-border bg-surface p-3">
              <Mail aria-hidden="true" className="size-5 shrink-0 text-text-muted" />
              <div className="flex min-w-0 flex-1 flex-col">
                <span id={labelId} className="font-semibold">
                  {t("settings:notifications.emailLabel")}
                </span>
                <span id={hintId} className="text-sm text-text-muted">
                  {t("settings:notifications.emailHint")}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-labelledby={labelId}
                aria-describedby={save.isError ? `${hintId} ${errorId}` : hintId}
                aria-disabled={save.isPending || undefined}
                onClick={() => {
                  if (!save.isPending) save.save({ email_notifications: !on });
                }}
                className={cn(
                  "pressable relative inline-flex h-11 w-14 shrink-0 items-center rounded-full border border-border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-disabled:cursor-progress",
                  on ? "bg-text" : "bg-surface-muted",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "block size-6 rounded-full bg-surface shadow-control transition-transform motion-reduce:transition-none",
                    on ? "translate-x-[1.75rem]" : "translate-x-1",
                  )}
                />
              </button>
            </div>
          );
        }}
      </WithSettings>
      {save.isError && (
        <p id={errorId} role="alert" className="text-sm text-danger">
          {t("errors:settings.saveFailed")}
        </p>
      )}
      <p className="rounded-lg bg-surface-muted p-4 text-sm text-text-muted">
        {t("settings:notifications.always")}
      </p>
    </SettingsSection>
  );
}
