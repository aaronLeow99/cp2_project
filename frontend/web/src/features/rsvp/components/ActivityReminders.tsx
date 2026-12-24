import { useState } from "react";
import { Waiting } from "../../../components/common/Waiting";
import { Button } from "../../../components/ui/button";
import { Skeleton } from "../../../components/ui/skeleton";
import { useAppTranslation } from "../../../lib/i18n";
import { useRsvpReminders } from "../api";
import { ReminderChoices } from "./ReminderChoices";

export function ActivityReminders({ activityId, rsvpId }: { activityId: string; rsvpId: string }) {
  const { t } = useAppTranslation();
  const [open, setOpen] = useState(false);
  return (
    <details
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="rounded-lg border border-border bg-surface px-3"
    >
      <summary className="min-h-11 cursor-pointer content-center font-semibold">
        {t("notifications:reminders.title")}
      </summary>
      {open && <ReminderEditor activityId={activityId} rsvpId={rsvpId} />}
    </details>
  );
}

function ReminderEditor({ activityId, rsvpId }: { activityId: string; rsvpId: string }) {
  const { t } = useAppTranslation();
  const { query, save } = useRsvpReminders(activityId, rsvpId);
  if (query.isPending)
    return (
      <Waiting onRetry={() => void query.refetch()}>
        <Skeleton className="h-20" />
      </Waiting>
    );
  if (query.isError)
    return (
      <div className="flex items-center gap-3">
        <p role="alert">{t("notifications:reminders.loadFailed")}</p>
        <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
          {t("common:retry")}
        </Button>
      </div>
    );
  return (
    <div className="flex flex-col gap-2 pb-3">
      <ReminderChoices
        title={t("notifications:reminders.offsets")}
        hint={t("notifications:reminders.activityHint")}
        selected={query.data}
        disabled={save.isPending}
        onChange={save.mutate}
      />
      {save.isError && (
        <p role="alert" className="text-body text-danger">
          {t("notifications:reminders.saveFailed")}
        </p>
      )}
    </div>
  );
}
