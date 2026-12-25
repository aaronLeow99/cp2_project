// Everyone with a booking, after the web's Roster: status, their level where the category asks, and
// Remove until the start. Only the host's Manage page shows it (INV-20).
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Avatar, Button, Skeleton } from "../../l1-controls";
import { ConfirmSheet, EmptyState, ErrorState } from "../../l2-compositions";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { usePersonName } from "../../lib/person-name";
import { notify } from "../../lib/toast-store";
import { removeParticipant, useRefreshManaged, useRoster, type RosterEntry } from "./api";
import { ListPanel } from "./ListPanel";

/**
 * The avatar with its gap, and the least room for a name: a long word fits. Without it, Remove goes below. The
 * group must not shrink: then React Native squeezes it before it starts a new line.
 */
const AVATAR = 48;
const NAME = 120;

const REMOVABLE: readonly RosterEntry["status"][] = ["confirmed", "offered", "waitlisted"];

export function Roster({ activity, canRemove }: { activity: Activity; canRemove: boolean }) {
  const { t } = useAppTranslation();
  const { radius, space } = useTheme();
  const { fontScale } = useWindowDimensions();
  const person = usePersonName();
  const nameOf = (row: RosterEntry) => person(row.display_name, row.is_deleted);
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
  const name = asked ? nameOf(asked.row) : "";
  return (
    <>
      <ListPanel>
        {rows.map((row) => (
          <ListPanel.Row key={row.id}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, flexGrow: 1, flexShrink: 0, flexBasis: AVATAR + NAME * fontScale, maxWidth: "100%" }}>
              <Avatar name={nameOf(row)} />
              <View style={{ flex: 1 }}>
                <AppText>{nameOf(row)}</AppText>
                <AppText variant="muted">{t(row.is_organiser ? "activity:manage.host" : `activity:manage.rsvp.${row.status}`)}</AppText>
                {activity.asks_level && !row.is_organiser && (
                  <AppText variant="muted">{t("activity:manage.levelOf", { level: t(row.level ? `common:levels.${row.level}` : "common:levels.notSet") })}</AppText>
                )}
              </View>
            </View>
            {canRemove && !row.is_organiser && REMOVABLE.includes(row.status) && (
              <Button
                variant="outline"
                label={t("activity:manage.remove")}
                accessibilityLabel={t("activity:manage.removeName", { name: nameOf(row) })}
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
