import { Check, Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { useId } from "react";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import type { ThemePreference } from "../../../lib/theme";
import { useSaveSettings } from "../api";
import { OPTION, SettingsSection, WithSettings } from "./SettingsSection";

const THEMES: { value: ThemePreference; icon: LucideIcon }[] = [
  { value: "light", icon: Sun },
  { value: "dark", icon: Moon },
  { value: "system", icon: Monitor },
];

/** A small page drawn in that theme's own tokens (`.light` and `.dark` scopes in tokens.css). */
function Preview({ scheme }: { scheme: "light" | "dark" }) {
  return (
    <span className={cn(scheme, "flex flex-1 flex-col gap-1.5 bg-bg p-2.5")}>
      <span className="h-2 w-2/3 rounded-full bg-text" />
      <span className="h-2 w-full rounded-full bg-surface" />
      <span className="h-2 w-5/6 rounded-full bg-surface" />
    </span>
  );
}

/** Light, Dark or System: applied and saved at once, rolled back if the save fails (T-W1.07). */
export function AppearanceSettings() {
  const { t } = useAppTranslation();
  const save = useSaveSettings();
  const labelId = useId();
  const errorId = useId();
  return (
    <SettingsSection
      title={t("settings:sections.appearance")}
      intro={t("settings:appearance.intro")}
    >
      <h3 id={labelId} className="text-label font-semibold">
        {t("settings:appearance.theme")}
      </h3>
      <WithSettings>
        {(settings) => (
          <div
            role="group"
            aria-labelledby={labelId}
            aria-describedby={save.isError ? errorId : undefined}
            aria-busy={save.isPending || undefined}
            className="grid gap-3 sm:grid-cols-3"
          >
            {THEMES.map(({ value, icon: Icon }) => {
              const selected = settings.theme === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={selected}
                  aria-disabled={save.isPending || undefined}
                  onClick={() => {
                    if (!selected && !save.isPending) save.save({ theme: value });
                  }}
                  className={cn(OPTION, "flex-col items-stretch")}
                >
                  <span
                    aria-hidden="true"
                    className="flex h-16 overflow-hidden rounded-sm border border-border"
                  >
                    {value === "system" ? (
                      <>
                        <Preview scheme="light" />
                        <Preview scheme="dark" />
                      </>
                    ) : (
                      <Preview scheme={value} />
                    )}
                  </span>
                  <span className="flex min-h-6 items-center gap-2 text-label font-semibold">
                    <Icon aria-hidden="true" className="size-4 shrink-0" />
                    <span className="flex-1">{t(`settings:appearance.${value}`)}</span>
                    {selected && <Check aria-hidden="true" className="size-4 shrink-0" />}
                  </span>
                  {value === "system" && (
                    <span className="text-small text-text-muted">
                      {t("settings:appearance.systemHint")}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </WithSettings>
      {save.isError && (
        <p id={errorId} role="alert" className="text-body text-danger">
          {t("errors:settings.saveFailed")}
        </p>
      )}
    </SettingsSection>
  );
}
