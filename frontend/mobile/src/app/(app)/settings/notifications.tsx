// Notification settings (A1.06), after the web's NotificationSettings: optional emails and the default
// reminders for future bookings. Important notices are always sent, and the screen says so (INV-24).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Mail from "lucide-react-native/icons/mail";
import { View } from "react-native";

import { useTheme } from "../../../l0-foundations";
import { AppText, Button, Card } from "../../../l1-controls";
import { Notice, SwitchRow } from "../../../l2-compositions";
import { useMe } from "../../../l4-features/auth/use-me";
import { disablePush, enablePush, pushIsEnabled } from "../../../l4-features/notifications/registration";
import { ReminderChoices } from "../../../l4-features/rsvp/ReminderChoices";
import { SettingsPage } from "../../../l4-features/settings/SettingsPage";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";

/** This phone's push registration, as it was before A1.06; its own task finishes it. */
function PushButton() {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const userId = useMe().data?.id;
  const push = useQuery({
    queryKey: ["push", userId],
    queryFn: () => pushIsEnabled(userId as string),
    enabled: userId !== undefined,
  });
  const toggle = useMutation({
    mutationFn: async (enable: boolean) => {
      if (!userId) return;
      if (enable) await enablePush(userId);
      else await disablePush(userId);
    },
    onSettled: () => client.invalidateQueries({ queryKey: ["push", userId] }),
  });
  return (
    <>
      <Button
        variant="outline"
        label={t(push.data ? "notifications:push.disable" : "notifications:push.enable")}
        disabled={toggle.isPending || push.isPending}
        onPress={() => toggle.mutate(!push.data)}
      />
      <Notice tone="error" message={toggle.isError ? t(errorKey(toggle.error, "notifications:push.updateFailed")) : ""} />
    </>
  );
}

export default function NotificationSettingsScreen() {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  return (
    <SettingsPage
      intro={t("settings:notifications.intro")}
      footer={
        <>
          <PushButton />
          <Notice message={t("settings:notifications.always")} />
        </>
      }
    >
      {(settings, save) => (
        <>
          <SwitchRow
            icon={Mail}
            title={t("settings:notifications.emailLabel")}
            hint={t("settings:notifications.emailHint")}
            on={settings.email_notifications}
            busy={save.isPending}
            onChange={(email_notifications) => save.save({ email_notifications })}
          />
          <Card>
            <AppText variant="card">{t("notifications:reminders.defaultTitle")}</AppText>
            <AppText variant="muted">{t("notifications:reminders.defaultHint")}</AppText>
            <View style={{ paddingTop: space.xs }}>
              <ReminderChoices
                selected={settings.extra_reminder_offsets ?? []}
                disabled={save.isPending}
                onChange={(extra_reminder_offsets) => save.save({ extra_reminder_offsets })}
              />
            </View>
          </Card>
        </>
      )}
    </SettingsPage>
  );
}
