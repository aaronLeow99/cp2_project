import { matchLocale } from "@gatherx/i18n/metadata";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { SkeletonRows, Waiting } from "../../../components/common/Waiting";
import { useOverlay } from "../../../lib/overlay-history";
import { OverlayGuard } from "../../../components/common/OverlayGuard";
import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import { Textarea } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { notify } from "../../../components/ui/toast";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { usePersonName } from "../../../lib/person-name";
import { formatDateTime } from "../../../lib/time";
import type { Activity } from "../../activities/api";
import { useAttendance, useManagement, type AttendanceEntry, type AttendanceUpdate } from "../api";

type Result = "attended" | "no_show";
type Correction = { row: AttendanceEntry; label: Result };

export function Attendance({ activity, account }: { activity: Activity; account: string }) {
  const { t, i18n } = useAppTranslation();
  const person = usePersonName();
  const [reason, setReason] = useState("");
  const attendance = useAttendance(account, activity.id);
  const manage = useManagement(account, activity);
  const save = useMutation({
    mutationFn: (body: AttendanceUpdate) => manage.verify(body),
    onSuccess: async () => {
      dialog.finish();
      notify("success", t("activity:manage.attendanceSaved"));
      await manage.refresh();
    },
    onError: () => manage.refresh(),
  });
  const dialog = useOverlay<Correction>({ onClose: () => save.reset() });
  const correction = dialog.data;

  if (attendance.isPending)
    return (
      <Waiting>
        <SkeletonRows />
      </Waiting>
    );
  if (attendance.isError)
    return <p role="alert">{t(errorKey(attendance.error, "activity:manage.failed"))}</p>;
  const [page] = attendance.data.pages;
  const rows = attendance.data.pages.flatMap(({ items }) => items);
  const deadline = formatDateTime(page.verification_deadline, matchLocale(i18n.languages));
  const send = (row: AttendanceEntry, label: Result, correction_reason?: string) =>
    save.mutate({
      action: "verify",
      activity_version: page.activity_version,
      rsvp_id: row.rsvp_id,
      label_version: row.label_version,
      label,
      correction_reason,
    });

  function choose(row: AttendanceEntry, label: Result) {
    save.reset();
    if (row.label_version === 0) send(row, label);
    else {
      setReason("");
      dialog.show({ row, label });
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body">{t("activity:manage.deadline", { date: deadline })}</p>
        {page.verification_open && rows.length > 0 && (
          <Button
            variant="outline"
            disabled={save.isPending}
            onClick={() =>
              save.mutate({
                action: "mark_remaining_present",
                activity_version: page.activity_version,
              })
            }
          >
            {t("activity:manage.markRemaining")}
          </Button>
        )}
      </div>
      {!page.verification_open && (
        <p className="text-body text-text-muted">{t("activity:manage.attendanceClosed")}</p>
      )}
      {save.error && !dialog.open && (
        <p role="alert" className="text-danger">
          {t(errorKey(save.error, "activity:manage.failed"))}
        </p>
      )}
      {!rows.length && <p>{t("activity:manage.emptyAttendance")}</p>}
      {rows.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
          {rows.map((row) => (
            <li
              key={row.rsvp_id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div className="min-w-0">
                <p className="font-medium break-words">
                  {person(row.display_name, row.is_deleted)}
                </p>
                <p className="text-body text-text-muted">
                  {t(
                    row.source === "checkin"
                      ? "activity:manage.checkedIn"
                      : `activity:manage.attendance.${row.label}`,
                  )}
                </p>
              </div>
              {page.verification_open && row.source !== "checkin" && (
                <div className="flex flex-wrap gap-2">
                  {(["attended", "no_show"] as const).map((label) => (
                    <Button
                      type="button"
                      key={label}
                      size="sm"
                      variant="outline"
                      disabled={save.isPending || row.label === label}
                      aria-label={t(
                        label === "attended"
                          ? "activity:manage.presentName"
                          : "activity:manage.absentName",
                        { name: person(row.display_name, row.is_deleted) },
                      )}
                      onClick={() => choose(row, label)}
                    >
                      {t(`activity:manage.attendance.${label}`)}
                    </Button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {attendance.hasNextPage && (
        <Button variant="outline" onClick={() => void attendance.fetchNextPage()}>
          {t("activity:manage.more")}
        </Button>
      )}
      <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
        {correction && (
          <DialogContent closeLabel={t("common:close")}>
            <OverlayGuard dirty={reason.trim() !== ""} busy={save.isPending} />
            <DialogHeader>
              <DialogTitle>
                {t("activity:manage.correct", {
                  name: person(correction.row.display_name, correction.row.is_deleted),
                })}
              </DialogTitle>
              <DialogDescription>{t("activity:manage.correctHint")}</DialogDescription>
            </DialogHeader>
            <form
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (reason.trim() && !save.isPending)
                  send(correction.row, correction.label, reason.trim());
              }}
            >
              <div className="flex flex-col gap-2">
                <Label htmlFor="attendance-reason">{t("activity:manage.reason")}</Label>
                <Textarea
                  id="attendance-reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  required
                  maxLength={1000}
                />
              </div>
              {save.error && (
                <p role="alert" className="text-danger">
                  {t(errorKey(save.error, "activity:manage.failed"))}
                </p>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={dialog.close}
                  disabled={save.isPending}
                >
                  {t("common:close")}
                </Button>
                <Button type="submit" disabled={!reason.trim() || save.isPending}>
                  {t("activity:manage.save")}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
