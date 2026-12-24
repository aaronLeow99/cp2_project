import { Mail } from "lucide-react";
import { useId } from "react";
import { TranslationGate } from "../../../components/common/TranslationGate";
import { SkeletonRows, Waiting } from "../../../components/common/Waiting";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import { useReload } from "../../../lib/reload";
import { ReminderChoices } from "../../rsvp/components/ReminderChoices";
import { useSaveSettings } from "../api";
import { SettingsSection, WithSettings } from "./SettingsSection";

const reminderTranslations = ["notifications"] as const;

function RemindersLoading() {
  const reload = useReload();
  return (
    <Waiting onRetry={() => void reload()}>
      <SkeletonRows />
    </Waiting>
  );
}

/**
 * The email switch covers booking confirmations and user-selected reminders (ADR 0022).
 * The defaults apply to future bookings. Settings roll back if the save fails.
 */
export function NotificationSettings() {
  return (
    <TranslationGate required={reminderTranslations} fallback={<RemindersLoading />}>
      <NotificationSettingsContent />
    </TranslationGate>
  );
}

function NotificationSettingsContent() {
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
            <>
              <div className="flex items-center gap-3 rounded-md border border-border bg-surface p-3">
                <Mail aria-hidden="true" className="size-5 shrink-0 text-text-muted" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span id={labelId} className="font-semibold">
                    {t("settings:notifications.emailLabel")}
                  </span>
                  <span id={hintId} className="text-body text-text-muted">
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
              <ReminderChoices
                title={t("notifications:reminders.defaultTitle")}
                hint={t("notifications:reminders.defaultHint")}
                selected={settings.extra_reminder_offsets ?? []}
                disabled={save.isPending}
                onChange={(extra_reminder_offsets) => save.save({ extra_reminder_offsets })}
              />
            </>
          );
        }}
      </WithSettings>
      {save.isError && (
        <p id={errorId} role="alert" className="text-body text-danger">
          {t("errors:settings.saveFailed")}
        </p>
      )}
      <p className="rounded-md bg-surface-muted p-4 text-body text-text-muted">
        {t("settings:notifications.always")}
      </p>
    </SettingsSection>
  );
}
