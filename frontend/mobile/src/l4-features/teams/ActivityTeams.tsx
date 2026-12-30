// The teams on the activity page (ADR 0030), after the web's ActivityTeams, for the host, members and people
// with an open offer. They see them only after the host has confirmed them, and never a level (INV-29).
import { router, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button, Skeleton } from "../../l1-controls";
import { ErrorState } from "../../l2-compositions";
import { phase } from "../../lib/activity-facts";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { viewerOf } from "../../lib/viewer";
import { TeamCards } from "./TeamCards";
import { useTeams } from "./use-teams";

export function ActivityTeams({ activity, now }: { activity: Activity; now: Date }) {
  const { t } = useAppTranslation();
  const { radius, space } = useTheme();
  const { role, rsvp, actions } = viewerOf(activity);
  const when = phase(activity, now);
  const on = activity.teams_enabled === true && activity.status !== "draft" && when !== "cancelled";
  const { data, isPending, isFetching, error, refetch } = useTeams(activity.id, on);
  // Nothing tells the phone about a result, so it is read again when the viewer comes back to this page.
  useFocusEffect(
    useCallback(() => {
      if (on) void refetch({ cancelRefetch: false });
    }, [on, refetch]),
  );
  if (!on || data === null || (data && !data.teams && when === "ended")) return null;
  const host = role.kind === "host";
  const without = data?.teams ? (data.without_team?.length ?? 0) : 0;
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.sm }}>
        <AppText variant="heading">{t("activity:teams.title")}</AppText>
        {actions.includes("manage") && (
          <Button
            variant="outline"
            accessibilityRole="link"
            label={t("activity:teams.manage")}
            onPress={() => router.push({ pathname: "/manage/[id]", params: { id: activity.id, tab: "teams" } })}
          />
        )}
      </View>
      {isPending && <Skeleton style={{ height: 120, borderRadius: radius.lg }} />}
      {!data && !isPending && (
        <ErrorState message={t(errorKey(error, "activity:teams.loadFailed"))} retryLabel={t("common:retry")} busy={isFetching} onRetry={() => void refetch()} />
      )}
      {without > 0 && <AppText>{t("activity:teams.without", { people: without })}</AppText>}
      {data?.teams && <TeamCards teams={data.teams} places={data.places} isMe={(person) => person.rsvp_id === rsvp?.id || (host && person.is_organiser)} />}
      {data && !data.teams && <AppText variant="muted">{t(host ? "activity:teams.waitingHost" : "activity:teams.waiting")}</AppText>}
    </View>
  );
}
