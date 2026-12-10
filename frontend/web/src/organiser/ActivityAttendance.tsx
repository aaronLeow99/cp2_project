import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  listAttendance,
  verifyAttendance,
  type AttendanceEntry,
  type AttendanceUpdate,
} from "./activities";

const labels: Record<AttendanceEntry["label"], string> = {
  pending: "Pending",
  attended: "Present",
  no_show: "Absent",
  unknown: "Unknown",
  excused: "Excused",
  not_applicable: "Not applicable",
};

export function ActivityAttendance({
  activityId,
  organiserId,
}: {
  activityId: string;
  organiserId: string;
}) {
  const [open, setOpen] = useState(false);
  const cache = useQueryClient();
  const key = ["organiser-attendance", organiserId, activityId] as const;
  const attendance = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam, signal }) => listAttendance(activityId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled: open,
  });
  const save = useMutation({
    mutationFn: (update: AttendanceUpdate) => verifyAttendance(activityId, update),
    onSettled: () => cache.invalidateQueries({ queryKey: key }),
  });
  const page = attendance.data?.pages[0];
  const rows = attendance.data?.pages.flatMap(({ items }) => items) ?? [];

  return (
    <section className="organiser-panel" aria-labelledby="attendance-heading">
      <div className="organiser-section-heading">
        <h2 id="attendance-heading">Attendance</h2>
        <button
          type="button"
          className="organiser-button secondary-button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Hide attendance" : "View attendance"}
        </button>
      </div>
      {open && attendance.isPending && <p role="status">Loading attendance…</p>}
      {open && attendance.error && (
        <p role="alert" className="organiser-alert">
          {attendance.error.message}
        </p>
      )}
      {open && page && (
        <>
          {page.activity_status === "published" && (
            <p className="organiser-hint">
              {page.verification_open ? "Verify by " : "Verification window: "}
              {page.verification_open
                ? new Date(page.verification_deadline).toLocaleString()
                : `${new Date(page.verification_opens_at).toLocaleString()} – ${new Date(page.verification_deadline).toLocaleString()}`}
            </p>
          )}
          {save.error && (
            <p role="alert" className="organiser-alert">
              {save.error.message}
            </p>
          )}
          {save.data && <p role="status">Attendance updated for {save.data.updated}.</p>}
          {rows.length === 0 && <p className="organiser-empty">No confirmed participants.</p>}
          {rows.length > 0 && (
            <ul className="roster-rows">
              {rows.map((row) => (
                <li key={`${row.rsvp_id}:${row.label_version}`}>
                  <strong>{row.display_name}</strong>
                  <span>{labels[row.label]}</span>
                  {page.verification_open && row.source !== "checkin" && (
                    <VerifyRow
                      row={row}
                      disabled={save.isPending}
                      onVerify={(label, reason) =>
                        save.mutate({
                          action: "verify",
                          activity_version: page.activity_version,
                          rsvp_id: row.rsvp_id,
                          label_version: row.label_version,
                          label,
                          correction_reason: reason,
                        })
                      }
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="roster-actions">
            {page.verification_open && rows.length > 0 && (
              <button
                type="button"
                disabled={save.isPending}
                className="organiser-button secondary-button"
                onClick={() => {
                  if (
                    window.confirm(
                      "Confirm all remaining unverified participants attended, including those on other pages?",
                    )
                  ) {
                    save.mutate({
                      action: "mark_remaining_present",
                      activity_version: page.activity_version,
                    });
                  }
                }}
              >
                Mark remaining present
              </button>
            )}
            {attendance.hasNextPage && (
              <button
                type="button"
                className="organiser-button secondary-button"
                disabled={attendance.isFetching}
                onClick={() => void attendance.fetchNextPage()}
              >
                Load more
              </button>
            )}
          </div>
        </>
      )}
      {open && !attendance.isPending && (
        <button
          type="button"
          className="organiser-button secondary-button"
          disabled={attendance.isFetching}
          onClick={() => void attendance.refetch()}
        >
          Refresh attendance
        </button>
      )}
    </section>
  );
}

function VerifyRow({
  row,
  disabled,
  onVerify,
}: {
  row: AttendanceEntry;
  disabled: boolean;
  onVerify: (label: "attended" | "no_show", reason?: string) => void;
}) {
  const [reason, setReason] = useState("");
  const correcting = row.label_version > 0;
  const ready = !disabled && (!correcting || reason.trim().length > 0);
  return (
    <div className="roster-actions">
      {correcting && (
        <input
          type="text"
          placeholder="Correction reason"
          maxLength={1000}
          aria-label={`Correction reason for ${row.display_name}`}
          value={reason}
          onChange={(event) => setReason(event.currentTarget.value)}
        />
      )}
      <button
        type="button"
        className="organiser-button secondary-button"
        disabled={!ready || row.label === "attended"}
        aria-label={`Mark ${row.display_name} present`}
        onClick={() => onVerify("attended", correcting ? reason.trim() : undefined)}
      >
        Present
      </button>
      <button
        type="button"
        className="organiser-button secondary-button"
        disabled={!ready || row.label === "no_show"}
        aria-label={`Mark ${row.display_name} absent`}
        onClick={() => onVerify("no_show", correcting ? reason.trim() : undefined)}
      >
        Absent
      </button>
    </div>
  );
}
