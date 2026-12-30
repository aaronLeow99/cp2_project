// Manage an activity (A1.04), for its host only, after the web's ManageActivityRoute: edit, copy the
// link, cancel, then the bookings, teams, attendance, gear and invitations.
import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { type ScrollView, View } from "react-native";

import { useTheme } from "../../../l0-foundations";
import { AppText, Button, Row } from "../../../l1-controls";
import { Notice, Screen, Tabs } from "../../../l2-compositions";
import { useActivityRealtime } from "../../../l4-features/activity/use-activity-realtime";
import { apiUrl } from "../../../l4-features/auth/session";
import { GearList } from "../../../l4-features/gear/GearList";
import { InviteManager } from "../../../l4-features/invites/InviteManager";
import { Attendance } from "../../../l4-features/manage/Attendance";
import { CancelSheet } from "../../../l4-features/manage/CancelSheet";
import { hostWindow } from "../../../l4-features/manage/window";
import { Roster } from "../../../l4-features/manage/Roster";
import { ShortfallNotice } from "../../../l4-features/manage/ShortfallNotice";
import { useManaged } from "../../../l4-features/manage/use-managed";
import { RemovePhotoSheet } from "../../../l4-features/photo/RemovePhotoSheet";
import { activityLink, canShare } from "../../../l4-features/share/links";
import { useCopyLink } from "../../../l4-features/share/use-copy-link";
import { TeamsPanel } from "../../../l4-features/teams/TeamsPanel";
import { useAppTranslation } from "../../../lib/i18n";
import type { Activity } from "../../../lib/models";
import { useNow } from "../../../lib/use-now";

type Section = "roster" | "teams" | "attendance" | "gear" | "invites";

export default function ManageScreen() {
  // The reminders to confirm who came open it at `tab: "attendance"`, the activity page at `tab: "teams"`.
  const { id, tab } = useLocalSearchParams<{ id: string; tab?: string }>();
  const { activity, instead } = useManaged(id);
  return activity ? <Manage key={activity.id} activity={activity} routeId={id} asked={tab === "attendance" || tab === "teams" ? tab : undefined} /> : instead;
}

function Manage({ activity, routeId, asked }: { activity: Activity; routeId: string; asked: Section | undefined }) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const now = useNow();
  const { started, canEdit, canCancel, beforeStart, hasTeams } = hostWindow(activity, now);
  const usual = started ? "attendance" : "roster";
  const [picked, setPicked] = useState<Section>(asked ?? usual);
  // The tab goes when teams are turned off.
  const section = picked === "teams" && !hasTeams ? usual : picked;
  const [cancel, setCancel] = useState({ open: false, opened: 0 });
  const [removingPhoto, setRemovingPhoto] = useState(false);
  const link = useCopyLink();
  const page = useRef<ScrollView>(null);
  useActivityRealtime(activity, routeId);
  return (
    <Screen scroller={page} edges={["left", "right", "bottom"]}>
      <AppText variant="title">{activity.title}</AppText>
      {activity.status === "cancelled" && <Notice message={activity.cancellation_reason ?? t("activity:bar.cancelledLine")} />}
      <ShortfallNotice activity={activity} now={now} />
      <Row>
        {canEdit && (
          <Button variant="outline" accessibilityRole="link" label={t("activity:manage.edit")} onPress={() => router.push({ pathname: "/edit/[id]", params: { id: activity.id } })} />
        )}
        {canShare(activity, new Date(now)) && (
          <Button variant="outline" label={t("activity:share.copy")} onPress={() => void link.copy(activityLink(apiUrl, activity.public_slug))} />
        )}
        {/* Until the start the photo is in the Edit form. */}
        {activity.cover_url && !canEdit && <Button variant="outline" label={t("activity:photo.remove")} onPress={() => setRemovingPhoto(true)} />}
        {canCancel && <Button variant="outline" label={t("activity:manage.cancelActivity")} onPress={() => setCancel(({ opened }) => ({ open: true, opened: opened + 1 }))} />}
      </Row>
      {/* The tabs scroll from edge to edge, past the page's own padding. */}
      <View style={{ marginHorizontal: -space.xl }}>
        <Tabs
          inset="xl"
          items={[
            { key: "roster", label: t("activity:manage.roster") },
            ...(hasTeams ? [{ key: "teams", label: t("activity:teams.title") }] : []),
            { key: "attendance", label: t("activity:manage.attendanceTab") },
            { key: "gear", label: t("activity:gear.title") },
            { key: "invites", label: t("activity:invites.tab") },
          ]}
          value={section}
          onChange={(key) => setPicked(key as Section)}
        />
      </View>
      {section === "roster" && <Roster activity={activity} canRemove={beforeStart} />}
      {section === "teams" && <TeamsPanel activity={activity} now={now} page={page} />}
      {section === "attendance" && <Attendance activity={activity} />}
      {section === "gear" && <GearList activity={activity} offerUntil={null} manage />}
      {section === "invites" && <InviteManager activity={activity} beforeStart={beforeStart} />}
      <CancelSheet key={cancel.opened} visible={cancel.open} activity={activity} afterStart={started} onClose={() => setCancel((state) => ({ ...state, open: false }))} />
      <RemovePhotoSheet visible={removingPhoto} activity={activity} onClose={() => setRemovingPhoto(false)} />
      {link.sheet}
    </Screen>
  );
}
