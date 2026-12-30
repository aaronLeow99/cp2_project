import { useId } from "react";
import { useAppTranslation } from "../../../lib/i18n";
import { useSaveSettings } from "../api";
import { SettingsSection, WithSettings } from "./SettingsSection";

const choices = ["everyone", "members", "private"] as const;

export function PrivacySettings() {
  const { t } = useAppTranslation();
  const save = useSaveSettings();
  const id = useId();
  return (
    <SettingsSection title={t("settings:sections.privacy")} intro={t("settings:privacy.intro")}>
      <WithSettings>
        {(settings) => (
          <fieldset className="min-w-0" disabled={save.isPending}>
            <legend className="mb-3 text-label font-semibold">
              {t("settings:privacy.visibility")}
            </legend>
            <div className="grid gap-2">
              {choices.map((choice) => (
                <label
                  key={choice}
                  className="group flex items-start gap-3 rounded-md border border-border p-3 has-checked:border-text has-checked:bg-surface-muted"
                >
                  <input
                    type="radio"
                    name={id}
                    value={choice}
                    checked={(settings.profile_visibility ?? "everyone") === choice}
                    aria-labelledby={`${id}-${choice}-label`}
                    aria-describedby={`${id}-${choice}`}
                    className="mt-1 size-4 shrink-0 accent-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    onChange={() => save.mutate({ profile_visibility: choice })}
                  />
                  <span className="flex min-w-0 flex-col gap-1">
                    <span id={`${id}-${choice}-label`} className="text-label font-semibold">
                      {t(`settings:privacy.${choice}`)}
                    </span>
                    <span
                      id={`${id}-${choice}`}
                      className="text-body text-text-muted group-has-checked:text-text"
                    >
                      {t(`settings:privacy.${choice}Hint`)}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {save.isError ? (
              <p role="alert" className="mt-3 text-body text-danger">
                {t("errors:settings.saveFailed")}
              </p>
            ) : (
              <p role="status" className="mt-3 text-body text-text-muted empty:sr-only">
                {save.isPending
                  ? t("settings:saving")
                  : save.isSuccess
                    ? t("settings:privacy.saved")
                    : ""}
              </p>
            )}
          </fieldset>
        )}
      </WithSettings>
    </SettingsSection>
  );
}
