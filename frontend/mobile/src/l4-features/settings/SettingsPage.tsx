import type { ReactNode } from "react";

import { useTheme } from "../../l0-foundations";
import { AppText, Skeleton } from "../../l1-controls";
import { ErrorState, Notice, Screen } from "../../l2-compositions";
import { useAppTranslation } from "../../lib/i18n";
import type { Settings } from "./patch";
import { useSaveSettings, useSettings } from "./use-settings";

type Save = ReturnType<typeof useSaveSettings>;

/** One section's screen: its intro, the controls once the settings are loaded, and a failed save. */
export function SettingsPage({ intro, children, footer }: { intro: string; children: (settings: Settings, save: Save) => ReactNode; footer?: ReactNode }) {
  const { t } = useAppTranslation();
  const { radius } = useTheme();
  const settings = useSettings();
  const save = useSaveSettings();
  return (
    <Screen edges={["left", "right", "bottom"]}>
      <AppText variant="muted">{intro}</AppText>
      {settings.isPending && [0, 1].map((key) => <Skeleton key={key} style={{ height: 96, borderRadius: radius.lg }} />)}
      {settings.isError && !settings.data && (
        <ErrorState message={t("errors:settings.loadFailed")} retryLabel={t("common:retry")} busy={settings.isFetching} onRetry={() => void settings.refetch()} />
      )}
      {settings.data && children(settings.data, save)}
      <Notice tone="error" message={save.isError ? t("errors:settings.saveFailed") : ""} />
      {footer}
    </Screen>
  );
}
