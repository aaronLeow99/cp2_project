// Notification settings (A1.06), after the web's NotificationSettings: optional emails and the default
// reminders for future bookings. Important notices are always sent, and the screen says so (INV-24).
// Phone push has no button here until it is set up (owner, 2026-12-24); its code stays in
// l4-features/notifications/registration.ts, and signing out still revokes a registration.
import Mail from "lucide-react-native/icons/mail";
import { View } from "react-native";

import { useTheme } from "../../../l0-foundations";
import { AppText, Card, Skeleton } from "../../../l1-controls";
import { ErrorState, Notice, Screen, SwitchRow } from "../../../l2-compositions";
import { ReminderChoices } from "../../../l4-features/rsvp/ReminderChoices";
import { useSaveSettings, useSettings } from "../../../l4-features/settings/use-settings";
import { useAppTranslation } from "../../../lib/i18n";

export default function NotificationSettingsScreen() {
  const { t } = useAppTranslation();
  const { radius, space } = useTheme();
  const settings = useSettings();
  const save = useSaveSettings();
  return (
    <Screen>
      <AppText variant="muted">{t("settings:notifications.intro")}</AppText>
      {settings.isPending && [0, 1].map((key) => <Skeleton key={key} style={{ height: 96, borderRadius: radius.lg }} />)}
      {settings.isError && !settings.data && (
        <ErrorState message={t("errors:settings.loadFailed")} retryLabel={t("common:retry")} busy={settings.isFetching} onRetry={() => void settings.refetch()} />
      )}
      {settings.data && (
        <>
          <SwitchRow
            icon={Mail}
            title={t("settings:notifications.emailLabel")}
            hint={t("settings:notifications.emailHint")}
            on={settings.data.email_notifications}
            busy={save.isPending}
            onChange={(email_notifications) => save.save({ email_notifications })}
          />
          <Card>
            <AppText variant="card">{t("notifications:reminders.defaultTitle")}</AppText>
            <AppText variant="muted">{t("notifications:reminders.defaultHint")}</AppText>
            <View style={{ paddingTop: space.xs }}>
              <ReminderChoices
                selected={settings.data.extra_reminder_offsets ?? []}
                disabled={save.isPending}
                onChange={(extra_reminder_offsets) => save.save({ extra_reminder_offsets })}
              />
            </View>
          </Card>
        </>
      )}
      <Notice tone="error" message={save.isError ? t("errors:settings.saveFailed") : ""} />
      <Notice message={t("settings:notifications.always")} />
    </Screen>
  );
}
