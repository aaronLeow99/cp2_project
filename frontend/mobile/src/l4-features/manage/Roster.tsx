// Everyone with a booking, after the web's Roster: status, their level where the category asks, and
// Remove until the start. Only the host's Manage page shows it (INV-20).
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Avatar, Button, Skeleton } from "../../l1-controls";
import { ConfirmSheet, EmptyState, ErrorState } from "../../l2-compositions";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { notify } from "../../lib/toast-store";
import { removeParticipant, useRefreshManaged, useRoster, type RosterEntry } from "./api";
import { ListPanel } from "./ListPanel";

const REMOVABLE: readonly RosterEntry["status"][] = ["confirmed", "offered", "waitlisted"];

export function Roster({ activity, canRemove }: { activity: Activity; canRemove: boolean }) {
  const { t } = useAppTranslation();
  const { radius } = useTheme();
  const roster = useRoster(activity.id);
  const refresh = useRefreshManaged(activity.id);
  const [asked, setAsked] = useState<{ row: RosterEntry; open: boolean }>();
  const remove = useMutation({
    mutationFn: (row: RosterEntry) => removeParticipant(activity.id, row),
    onSuccess: () => notify("success", t("activity:manage.removed")),
    onError: (cause) => notify("error", t(errorKey(cause, "activity:manage.failed"))),
    onSettled: refresh,
  });

  if (roster.isPending) return <Skeleton style={{ height: 160, borderRadius: radius.lg }} />;
  if (!roster.data)
    return <ErrorState message={t(errorKey(roster.error, "activity:manage.failed"))} retryLabel={t("common:retry")} busy={roster.isFetching} onRetry={() => void roster.refetch()} />;
  const rows = roster.data.pages.flatMap(({ items }) => items);
  if (rows.length === 0) return <EmptyState message={t("activity:manage.emptyRoster")} />;
  const name = asked?.row.display_name ?? "";
  return (
    <>
      <ListPanel>
        {rows.map((row) => (
          <ListPanel.Row key={row.id}>
            <Avatar name={row.display_name} />
            <View style={{ flex: 1 }}>
              <AppText>{row.display_name}</AppText>
              <AppText variant="muted">{t(row.is_organiser ? "activity:manage.host" : `activity:manage.rsvp.${row.status}`)}</AppText>
              {activity.asks_level && !row.is_organiser && (
                <AppText variant="muted">{t("activity:manage.levelOf", { level: t(row.level ? `common:levels.${row.level}` : "common:levels.notSet") })}</AppText>
              )}
            </View>
            {canRemove && !row.is_organiser && REMOVABLE.includes(row.status) && (
              <Button
                variant="outline"
                label={t("activity:manage.remove")}
                accessibilityLabel={t("activity:manage.removeName", { name: row.display_name })}
                pending={remove.isPending && remove.variables.id === row.id}
                disabled={remove.isPending && remove.variables.id !== row.id}
                onPress={() => setAsked({ row, open: true })}
              />
            )}
          </ListPanel.Row>
        ))}
      </ListPanel>
      {roster.hasNextPage && <Button variant="outline" label={t("activity:manage.more")} pending={roster.isFetchingNextPage} onPress={() => void roster.fetchNextPage()} />}
      <ConfirmSheet
        visible={asked?.open ?? false}
        title={t("activity:manage.removeName", { name })}
        body={t("activity:manage.removeHint")}
        action={t("activity:manage.remove")}
        stay={t("activity:manage.keepParticipant")}
        onStay={() => setAsked((state) => state && { ...state, open: false })}
        onConfirm={() => {
          setAsked((state) => state && { ...state, open: false });
          if (asked && !remove.isPending) remove.mutate(asked.row);
        }}
      />
    </>
  );
}
