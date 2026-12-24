// The confirmed participant's own reminders for one activity, after the web's ActivityReminders. The
// choice is saved at once; a failure keeps the saved one and says so.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import ChevronUp from "lucide-react-native/icons/chevron-up";
import { createElement, useState } from "react";
import { Pressable, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Skeleton } from "../../l1-controls";
import { CheckRow, ErrorState, Notice } from "../../l2-compositions";
import { AppError } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { readOwnRsvp, saveReminders, type ReminderOffset } from "./api";

const OFFSETS: readonly ReminderOffset[] = [30, 60, 180];

export function Reminders({ activityId, rsvpId }: { activityId: string; rsvpId: string }) {
  const { t } = useAppTranslation();
  const { colors, radius, space } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: space.lg }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{ minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}
      >
        <AppText variant="card" style={{ flexShrink: 1 }}>{t("notifications:reminders.title")}</AppText>
        {createElement(open ? ChevronUp : ChevronDown, { size: 20, strokeWidth: 1.75, color: colors.textMuted })}
      </Pressable>
      {open && <Editor activityId={activityId} rsvpId={rsvpId} />}
    </View>
  );
}

function Editor({ activityId, rsvpId }: { activityId: string; rsvpId: string }) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const client = useQueryClient();
  const queryKey = ["rsvps", "reminders", activityId, rsvpId];
  const query = useQuery({
    queryKey,
    queryFn: async ({ signal }): Promise<ReminderOffset[]> => {
      const rsvp = await readOwnRsvp(activityId, signal);
      if (rsvp?.id !== rsvpId) throw new AppError("notifications:reminders.loadFailed");
      return rsvp.reminder_offsets ?? [];
    },
  });
  const save = useMutation({
    mutationFn: (offsets: ReminderOffset[]) => saveReminders(rsvpId, offsets),
    onSuccess: (saved) => client.setQueryData(queryKey, saved),
  });
  if (query.isPending) return <Skeleton style={{ height: 144, marginBottom: space.lg }} />;
  if (query.isError)
    return (
      <View style={{ paddingBottom: space.lg }}>
        <ErrorState message={t("notifications:reminders.loadFailed")} retryLabel={t("common:retry")} busy={query.isFetching} onRetry={() => void query.refetch()} />
      </View>
    );
  const selected = query.data;
  return (
    <View style={{ paddingBottom: space.md }}>
      <AppText variant="muted">{t("notifications:reminders.activityHint")}</AppText>
      {OFFSETS.map((offset) => (
        <CheckRow
          key={offset}
          label={t("notifications:reminders.offset", { minutes: offset })}
          checked={selected.includes(offset)}
          disabled={save.isPending}
          onPress={() => save.mutate(OFFSETS.filter((value) => (value === offset ? !selected.includes(value) : selected.includes(value))))}
        />
      ))}
      <Notice tone="error" message={save.isError ? t("notifications:reminders.saveFailed") : ""} />
    </View>
  );
}
