import { useId, type ReactNode } from "react";
import { Button } from "../../../components/ui/button";
import { Skeleton } from "../../../components/ui/skeleton";
import { useAppTranslation } from "../../../lib/i18n";
import { useSettings, type Settings } from "../api";

/** One settings section: its heading and intro, then the controls (refined-mono Settings). */
export function SettingsSection({
  title,
  intro,
  children,
}: {
  title: string;
  intro: string;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-5 rounded-3xl border border-border bg-surface p-5 md:p-7"
    >
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="font-display text-xl font-bold tracking-tight">
          {title}
        </h2>
        <p className="text-sm text-text-muted">{intro}</p>
      </div>
      {children}
    </section>
  );
}

/** The saved settings for a section's controls, with loading and error states. */
export function WithSettings({ children }: { children: (settings: Settings) => ReactNode }) {
  const { t } = useAppTranslation();
  const settings = useSettings();
  if (settings.isPending) {
    return (
      <div role="status" aria-label={t("common:loading")} className="grid gap-3 sm:grid-cols-3">
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
      </div>
    );
  }
  if (settings.isError) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="alert" className="text-sm text-text-muted">
          {t("errors:settings.loadFailed")}
        </p>
        <Button variant="outline" onClick={() => void settings.refetch()}>
          {t("common:retry")}
        </Button>
      </div>
    );
  }
  return children(settings.data);
}

/** A choice card: a toggle with `aria-pressed` (ui-spec), 44 px or taller. */
export const OPTION =
  "pressable flex w-full items-center gap-3 rounded-2xl border border-border bg-surface p-3 text-left text-text hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-pressed:border-text aria-pressed:shadow-control aria-disabled:cursor-progress";
