// The host confirms who came, after the web's Attendance. Never optimistic. Someone not marked stays
// "Unknown", which does not mean absent (INV-11). Changing a recorded result asks for a reason.
import { formatDateTime } from "@gatherx/i18n/time";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button, Row, Skeleton } from "../../l1-controls";
import { EmptyState, ErrorState, Notice, Sheet, TextField } from "../../l2-compositions";
import { errorKey } from "../../lib/errors";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { usePersonName } from "../../lib/person-name";
import { notify } from "../../lib/toast-store";
import { useAttendance, useRefreshManaged, verifyAttendance, type AttendanceEntry, type AttendanceUpdate } from "./api";
import { ListPanel } from "./ListPanel";

const RESULTS = ["attended", "no_show"] as const;
type Outcome = (typeof RESULTS)[number];

export function Attendance({ activity }: { activity: Activity }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { radius } = useTheme();
  const person = usePersonName();
  const nameOf = (row: AttendanceEntry) => person(row.display_name, row.is_deleted);
  const attendance = useAttendance(activity.id);
  const refresh = useRefreshManaged(activity.id);
  const [correction, setCorrection] = useState<{ row: AttendanceEntry; label: Outcome; open: boolean }>();
  const [reason, setReason] = useState("");
  const closeCorrection = () => setCorrection((state) => state && { ...state, open: false });
  const save = useMutation({
    mutationFn: (body: AttendanceUpdate) => verifyAttendance(activity.id, body),
    onSuccess: () => {
      closeCorrection();
      notify("success", t("activity:manage.attendanceSaved"));
    },
    onSettled: refresh,
  });

  if (attendance.isPending) return <Skeleton style={{ height: 160, borderRadius: radius.lg }} />;
  if (!attendance.data)
    return (
      <ErrorState message={t(errorKey(attendance.error, "activity:manage.failed"))} retryLabel={t("common:retry")} busy={attendance.isFetching} onRetry={() => void attendance.refetch()} />
    );
  const [page] = attendance.data.pages;
  const rows = attendance.data.pages.flatMap(({ items }) => items);
  const send = (row: AttendanceEntry, label: Outcome, correction_reason?: string) =>
    save.mutate({ action: "verify", activity_version: page.activity_version, rsvp_id: row.rsvp_id, label_version: row.label_version, label, correction_reason });
  const choose = (row: AttendanceEntry, label: Outcome) => {
    save.reset();
    if (row.label_version === 0) send(row, label);
    else {
      setReason("");
      setCorrection({ row, label, open: true });
    }
  };
  const error = save.isError ? t(errorKey(save.error, "activity:manage.failed")) : "";
  return (
    <>
      <AppText variant="muted">{t("activity:manage.deadline", { date: formatDateTime(page.verification_deadline, locale) })}</AppText>
      {!page.verification_open && <AppText variant="muted">{t("activity:manage.attendanceClosed")}</AppText>}
      <Notice tone="error" message={correction?.open ? "" : error} />
      {rows.length === 0 ? (
        <EmptyState message={t("activity:manage.emptyAttendance")} />
      ) : (
        <ListPanel>
          {rows.map((row) => (
            <ListPanel.Row key={row.rsvp_id}>
              <View style={{ flexGrow: 1, flexBasis: 120 }}>
                <AppText>{nameOf(row)}</AppText>
                <AppText variant="muted">{t(row.source === "checkin" ? "activity:manage.checkedIn" : `activity:manage.attendance.${row.label}`)}</AppText>
              </View>
              {page.verification_open && row.source !== "checkin" && (
                <Row>
                  {RESULTS.map((label) => (
                    <Button
                      key={label}
                      variant="outline"
                      label={t(`activity:manage.attendance.${label}`)}
                      accessibilityLabel={t(label === "attended" ? "activity:manage.presentName" : "activity:manage.absentName", { name: nameOf(row) })}
                      selected={row.label === label}
                      disabled={save.isPending || row.label === label}
                      onPress={() => choose(row, label)}
                    />
                  ))}
                </Row>
              )}
            </ListPanel.Row>
          ))}
        </ListPanel>
      )}
      {attendance.hasNextPage && (
        <Button variant="outline" label={t("activity:manage.more")} pending={attendance.isFetchingNextPage} onPress={() => void attendance.fetchNextPage()} />
      )}
      {page.verification_open && rows.length > 0 && (
        <Button
          variant="outline"
          label={t("activity:manage.markRemaining")}
          pending={save.isPending && save.variables.action === "mark_remaining_present"}
          disabled={save.isPending}
          onPress={() => save.mutate({ action: "mark_remaining_present", activity_version: page.activity_version })}
        />
      )}
      {correction && (
        <Sheet
          visible={correction.open}
          title={t("activity:manage.correct", { name: nameOf(correction.row) })}
          onClose={() => {
            if (save.isPending) return;
            closeCorrection();
            save.reset();
          }}
          closeLabel={t("common:close")}
          footer={
            <Button
              variant="primary"
              label={t("activity:manage.save")}
              disabled={reason.trim() === ""}
              pending={save.isPending}
              onPress={() => send(correction.row, correction.label, reason.trim())}
            />
          }
        >
          <AppText>{t("activity:manage.correctHint")}</AppText>
          <TextField label={t("activity:manage.reason")} value={reason} onChangeText={setReason} maxLength={1000} multiline />
          <Notice tone="error" message={error} />
        </Sheet>
      )}
    </>
  );
}
