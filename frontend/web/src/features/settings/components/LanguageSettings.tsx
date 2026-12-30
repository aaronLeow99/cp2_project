import { localeNames, type Locale } from "@gatherx/i18n/metadata";
import { Check, Globe } from "lucide-react";
import { useId, useState } from "react";
import { cn } from "../../../lib/cn";
import { prepareLocale, useAppTranslation } from "../../../lib/i18n";
import { useSaveSettings } from "../api";
import { OPTION, SettingsSection, WithSettings } from "./SettingsSection";

/** The mark on each option (refined-mono): never translated. */
const LANGUAGES: { value: Locale; mark: string; key: "en" | "zh" | "ms" }[] = [
  { value: "en", mark: "EN", key: "en" },
  { value: "zh-CN", mark: "文", key: "zh" },
  { value: "ms", mark: "MS", key: "ms" },
];

/**
 * The interface language: it changes at once and is saved; rolled back if the save fails. Until
 * the user chooses, the browser's language is the one marked (T-W1.07).
 */
export function LanguageSettings() {
  const { t, i18n } = useAppTranslation();
  const save = useSaveSettings();
  const errorId = useId();
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  async function selectLocale(locale: Locale) {
    setLoading(true);
    setLoadFailed(false);
    try {
      await prepareLocale(locale);
      save.save({ locale });
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }

  const pending = loading || save.isPending;
  return (
    <SettingsSection title={t("settings:sections.language")} intro={t("settings:language.intro")}>
      <WithSettings>
        {(settings) => {
          const shown = settings.locale ?? i18n.language;
          return (
            <div
              role="group"
              aria-label={t("settings:sections.language")}
              aria-describedby={save.isError || loadFailed ? errorId : undefined}
              aria-busy={pending || undefined}
              className="flex flex-col gap-3"
            >
              {LANGUAGES.map(({ value, mark, key }) => {
                const selected = shown === value;
                return (
                  <button
                    key={value}
                    type="button"
                    lang={value}
                    aria-pressed={selected}
                    aria-disabled={pending || undefined}
                    onClick={() => {
                      if (settings.locale !== value && !pending) void selectLocale(value);
                    }}
                    className={cn(OPTION, "min-h-16")}
                  >
                    <span
                      aria-hidden="true"
                      className="flex size-10 shrink-0 items-center justify-center rounded-sm bg-surface-muted text-label font-semibold"
                    >
                      {mark}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="font-semibold">{localeNames[value]}</span>
                      <span lang={i18n.language} className="text-body text-text-muted">
                        {t(`settings:language.names.${key}`)}
                      </span>
                    </span>
                    {selected && <Check aria-hidden="true" className="size-5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          );
        }}
      </WithSettings>
      {(save.isError || loadFailed) && (
        <p id={errorId} role="alert" className="text-body text-danger">
          {t(loadFailed ? "errors:translation.loadFailed" : "errors:settings.saveFailed")}
        </p>
      )}
      <p className="flex items-start gap-3 rounded-md bg-surface-muted p-4 text-body text-text-muted">
        <Globe aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {t("settings:language.timeNote")}
      </p>
    </SettingsSection>
  );
}
