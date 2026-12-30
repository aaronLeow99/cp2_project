// Notification settings (A1.06), after the web's NotificationSettings: optional emails and the default
// reminders for future bookings. Important notices are always sent, and the screen says so (INV-24).
// Push has a switch for the person's own reminders only, and says what keeps it from arriving on this phone (A1.21).
import BellRing from "lucide-react-native/icons/bell-ring";
import Mail from "lucide-react-native/icons/mail";
import { View } from "react-native";

import { useTheme } from "../../../l0-foundations";
import { AppText, Card } from "../../../l1-controls";
import { Notice, SwitchRow } from "../../../l2-compositions";
import { PushOnPhone } from "../../../l4-features/notifications/PushOnPhone";
import { ReminderChoices } from "../../../l4-features/rsvp/ReminderChoices";
import { SettingsPage } from "../../../l4-features/settings/SettingsPage";
import { useAppTranslation } from "../../../lib/i18n";

export default function NotificationSettingsScreen() {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  return (
    <SettingsPage
      intro={t("app:push.intro")}
      footer={<Notice message={t("settings:notifications.always")} />}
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
          <SwitchRow
            icon={BellRing}
            title={t("app:push.label")}
            hint={t("app:push.hint")}
            on={settings.push_notifications ?? true}
            busy={save.isPending}
            onChange={(push_notifications) => save.save({ push_notifications })}
          />
          <PushOnPhone />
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
