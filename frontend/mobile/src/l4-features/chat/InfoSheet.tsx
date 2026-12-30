// Group details, after the web's InfoPanel: the plan, Mute, Copy link, a link to the activity and
// Leave. No member list: a member has no roster.
import { formatDateTime } from "@gatherx/i18n/time";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import CalendarDays from "lucide-react-native/icons/calendar-days";
import MapPin from "lucide-react-native/icons/map-pin";
import { createElement } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button } from "../../l1-controls";
import { Sheet } from "../../l2-compositions";
import { errorKey } from "../../lib/errors";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { usePersonName } from "../../lib/person-name";
import { notify } from "../../lib/toast-store";
import { chatKeys, setMute } from "./api";
import { isMuted, mutedForever } from "./timeline";

type Props = {
  visible: boolean;
  activity: Activity;
  mutedUntil: string | null;
  onClose: () => void;
  onDetails: () => void;
  /** Absent for an activity that cannot be shared with a plain link. */
  onCopyLink: (() => void) | undefined;
  onLeave: () => void;
};

export function InfoSheet({ visible, activity, mutedUntil, onClose, onDetails, onCopyLink, onLeave }: Props) {
  const { t } = useAppTranslation();
  const person = usePersonName();
  const locale = useLocale();
  const { colors, space } = useTheme();
  const client = useQueryClient();
  const muted = isMuted(mutedUntil, new Date());
  const mute = useMutation({
    mutationFn: () => setMute(activity.id, muted ? null : mutedForever(new Date())),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: chatKeys.list });
      void client.invalidateQueries({ queryKey: chatKeys.dot });
      notify("success", t(muted ? "chat:panel.unmuted" : "chat:panel.muted"));
    },
    onError: (cause) => notify("error", t(errorKey(cause, "chat:panel.muteFailed"))),
  });
  const line = (icon: typeof MapPin, text: string) => (
    <View style={{ flexDirection: "row", gap: space.md }}>
      {createElement(icon, { size: 20, strokeWidth: 1.75, color: colors.textMuted })}
      <AppText variant="muted" style={{ flex: 1 }}>{text}</AppText>
    </View>
  );
  return (
    <Sheet visible={visible} title={t("chat:panel.title")} onClose={onClose} closeLabel={t("common:close")}>
      <AppText variant="card">{activity.title}</AppText>
      {activity.organiser_name !== "" && <AppText variant="muted">{t("chat:room.hostedBy", { name: person(activity.organiser_name, activity.organiser_deleted) })}</AppText>}
      <View style={{ gap: space.sm, paddingVertical: space.md }}>
        <AppText variant="label">{t("chat:panel.plan")}</AppText>
        {line(CalendarDays, formatDateTime(activity.starts_at, locale))}
        {line(MapPin, activity.venue.name)}
      </View>
      <Button variant="outline" accessibilityRole="link" label={t("chat:panel.details")} onPress={onDetails} />
      {onCopyLink && <Button variant="outline" label={t("activity:share.copy")} onPress={onCopyLink} />}
      <Button variant="outline" label={t(muted ? "chat:panel.unmute" : "chat:panel.mute")} pending={mute.isPending} onPress={() => mute.mutate()} />
      {activity.viewer?.actions.includes("leave") && <Button variant="outline" label={t("chat:panel.leave")} onPress={onLeave} />}
    </Sheet>
  );
}
