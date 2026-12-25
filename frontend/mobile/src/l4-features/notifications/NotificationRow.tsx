import { formatDateTime, formatDay, formatTime } from "@gatherx/i18n/time";
import Bell from "lucide-react-native/icons/bell";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import CalendarX from "lucide-react-native/icons/calendar-x";
import CircleCheck from "lucide-react-native/icons/circle-check";
import ClipboardCheck from "lucide-react-native/icons/clipboard-check";
import Hourglass from "lucide-react-native/icons/hourglass";
import MapPin from "lucide-react-native/icons/map-pin";
import TimerOff from "lucide-react-native/icons/timer-off";
import UserMinus from "lucide-react-native/icons/user-minus";
import { router } from "expo-router";
import { createElement, useState } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, PressableScale } from "../../l1-controls";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import { notify } from "../../lib/toast-store";
import { dayKey } from "../chat/timeline";
import { openActivity } from "../discovery/open-activity";
import { openedFrom } from "../rsvp/attribution";
import { AcceptOffer } from "./AcceptOffer";
import type { NotificationItem } from "./api";
import { asksAttendance, knownKind, type KnownKind } from "./inbox";

const ICONS: Record<KnownKind, typeof Bell> = {
  rsvp_confirmed: CircleCheck,
  rsvp_offer: Hourglass,
  rsvp_changed: CalendarClock,
  venue_changed: MapPin,
  rsvp_removed: UserMinus,
  activity_cancelled: CalendarX,
  rsvp_expired: TimerOff,
  t24_standard: CalendarClock,
  t2_standard: CalendarClock,
  user_reminder: CalendarClock,
  verify_reminder: ClipboardCheck,
  verify_last_call: ClipboardCheck,
  other: Bell,
};

const ICON_BOX = 40;

/**
 * One notification. Its text is made from its kind and the activity's title; the API stores no text.
 * Opening it marks it read and goes to the activity; one that asks the host who came goes to the
 * attendance in Manage. An offer still open to the user can be accepted here; one that is not says so.
 */
export function NotificationRow({ item, onOpened }: { item: NotificationItem; onOpened: (id: string) => void }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, fonts, radius, space } = useTheme();
  const [accepted, setAccepted] = useState(false);
  const kind = knownKind(item.kind);
  const unread = item.read_at === null;
  const line = t(`notifications:kind.${kind}`, { title: item.activity.title });
  const attendance = asksAttendance(kind);
  const time = formatDateTime(item.activity.starts_at, locale);
  // That activity is over, so "Starts" would be wrong.
  const starts = attendance ? time : t("notifications:when", { time });
  const today = dayKey(item.created_at) === dayKey(new Date());
  const at = today ? formatTime(item.created_at, locale) : formatDay(item.created_at, locale);
  const offer = kind === "rsvp_offer" && !accepted ? item.offer : null;
  const below = { paddingLeft: ICON_BOX + space.md + space.sm, paddingRight: space.sm, paddingBottom: space.sm };

  return (
    <View>
      <PressableScale
        radius={radius.md}
        accessibilityRole="link"
        accessibilityLabel={[line, unread ? t("notifications:unread") : null, starts, at].filter(Boolean).join(", ")}
        onPress={() => {
          if (unread) onOpened(item.id);
          if (attendance) router.push({ pathname: "/manage/[id]", params: { id: item.activity.id, tab: "attendance" } });
          else openActivity(item.activity.public_slug, openedFrom("other"));
        }}
        style={{ minHeight: 64, flexDirection: "row", alignItems: "flex-start", gap: space.md, padding: space.sm }}
      >
        <View style={{ width: ICON_BOX, height: ICON_BOX, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: colors.primarySoft }}>
          {createElement(ICONS[kind], { size: 20, strokeWidth: 1.75, color: colors.text })}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText style={unread ? { fontFamily: fonts.semibold } : undefined}>{line}</AppText>
          <AppText variant="small">{starts}</AppText>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <AppText variant="small">{at}</AppText>
          {unread && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.teal }} />}
        </View>
      </PressableScale>
      {offer && (
        <View style={{ ...below, gap: space.sm, alignItems: "flex-start" }}>
          <AppText variant="small">{t("notifications:offer.until", { time: formatDateTime(offer.expires_at, locale) })}</AppText>
          <AcceptOffer
            activityId={item.activity.id}
            rsvpId={offer.rsvp_id}
            version={offer.version}
            onAnswer={(failure) => {
              setAccepted(failure === null);
              if (failure) notify("error", t(failure));
              else notify("success", t("notifications:offer.accepted"));
            }}
          />
        </View>
      )}
      {kind === "rsvp_offer" && !offer && (
        <AppText variant="small" style={below}>{t(accepted ? "notifications:offer.accepted" : "notifications:offer.ended")}</AppText>
      )}
    </View>
  );
}
