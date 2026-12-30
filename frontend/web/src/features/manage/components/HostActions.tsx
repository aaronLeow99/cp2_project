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
  DialogTrigger,
} from "../../../components/ui/dialog";
import { Textarea } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { notify } from "../../../components/ui/toast";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { usePersonName } from "../../../lib/person-name";
import { type Activity } from "../../activities/api";
import { useManagement, useRoster, type RosterEntry } from "../api";

export function CancelActivity({
  account,
  activity,
  afterStart,
}: {
  account: string;
  activity: Activity;
  afterStart: boolean;
}) {
  const { t } = useAppTranslation();
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const manage = useManagement(account, activity);
  const cancel = useMutation({
    mutationFn: () =>
      manage.cancel({
        version: activity.version,
        reason: reason.trim(),
        no_activity_held: afterStart && confirmed,
      }),
    onSuccess: async () => {
      dialog.finish();
      notify("success", t("activity:manage.cancelled"));
      await manage.refresh();
    },
    onError: () => manage.refresh(),
  });
  const dialog = useOverlay({
    onClose: () => {
      setReason("");
      setConfirmed(false);
      cancel.reset();
    },
  });

  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline">{t("activity:manage.cancelActivity")}</Button>
      </DialogTrigger>
      <DialogContent closeLabel={t("common:close")}>
        <OverlayGuard dirty={confirmed || reason.trim() !== ""} busy={cancel.isPending} />
        <DialogHeader>
          <DialogTitle>{t("activity:manage.cancelActivity")}</DialogTitle>
          <DialogDescription>
            {t(afterStart ? "activity:manage.cancelAfter" : "activity:manage.cancelBefore")}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!cancel.isPending && reason.trim() && (!afterStart || confirmed)) cancel.mutate();
          }}
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="host-cancel-reason">{t("activity:manage.reason")}</Label>
            <Textarea
              id="host-cancel-reason"
              required
              maxLength={300}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
          {afterStart && (
            <label className="flex min-h-11 items-center gap-3 text-body">
              <input
                type="checkbox"
                required
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
                className="size-5 shrink-0 accent-primary"
              />
              {t("activity:manage.didNotTakePlace")}
            </label>
          )}
          {cancel.error && (
            <p role="alert" className="text-body text-danger">
              {t(errorKey(cancel.error, "activity:manage.failed"))}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={dialog.close}
              disabled={cancel.isPending}
            >
              {t("activity:manage.keepActivity")}
            </Button>
            <Button
              type="submit"
              variant="danger"
              disabled={!reason.trim() || (afterStart && !confirmed) || cancel.isPending}
            >
              {t("activity:manage.cancelForAll")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RemoveParticipant({
  row,
  account,
  activity,
}: {
  row: RosterEntry;
  account: string;
  activity: Activity;
}) {
  const { t } = useAppTranslation();
  const name = usePersonName()(row.display_name, row.is_deleted);
  const manage = useManagement(account, activity);
  const remove = useMutation({
    mutationFn: () => manage.remove(row),
    onSuccess: async () => {
      dialog.finish();
      notify("success", t("activity:manage.removed"));
      await manage.refresh();
    },
    onError: () => manage.refresh(),
  });
  const dialog = useOverlay({ onClose: () => remove.reset() });

  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" aria-label={t("activity:manage.removeName", { name })}>
          {t("activity:manage.remove")}
        </Button>
      </DialogTrigger>
      <DialogContent closeLabel={t("common:close")}>
        <OverlayGuard busy={remove.isPending} />
        <DialogHeader>
          <DialogTitle>{t("activity:manage.removeName", { name })}</DialogTitle>
          <DialogDescription>{t("activity:manage.removeHint")}</DialogDescription>
        </DialogHeader>
        {remove.error && (
          <p role="alert" className="text-body text-danger">
            {t(errorKey(remove.error, "activity:manage.failed"))}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={dialog.close} disabled={remove.isPending}>
            {t("activity:manage.keepParticipant")}
          </Button>
          <Button variant="danger" onClick={() => remove.mutate()} disabled={remove.isPending}>
            {t("activity:manage.remove")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Roster({
  account,
  activity,
  canRemove,
}: {
  account: string;
  activity: Activity;
  canRemove: boolean;
}) {
  const { t } = useAppTranslation();
  const person = usePersonName();
  const roster = useRoster(account, activity.id);
  // Levels are shown only where the category asks, as the detail says (`asks_level`); the
  // roster sends them to the host alone (INV-29). An RSVP from before levels reads "Not set".
  const asksLevel = activity.asks_level;
  if (roster.isPending)
    return (
      <Waiting>
        <SkeletonRows />
      </Waiting>
    );
  // It asks again when somebody joins or leaves. An update that fails leaves the list as it is.
  if (!roster.data)
    return <p role="alert">{t(errorKey(roster.error, "activity:manage.failed"))}</p>;
  const rows = roster.data.pages.flatMap(({ items }) => items);
  if (!rows.length) return <p>{t("activity:manage.emptyRoster")}</p>;

  return (
    <div className="flex flex-col gap-4">
      <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
        {rows.map((row) => (
          <li key={row.id} className="flex min-h-16 items-center justify-between gap-3 px-4 py-2">
            <div className="min-w-0">
              <p className="font-medium break-words">{person(row.display_name, row.is_deleted)}</p>
              <p className="text-body text-text-muted">
                {t(
                  row.is_organiser ? "activity:manage.host" : `activity:manage.rsvp.${row.status}`,
                )}
              </p>
              {asksLevel && !row.is_organiser && (
                <p className="text-body text-text-muted">
                  {t("activity:manage.levelOf", {
                    level: t(row.level ? `common:levels.${row.level}` : "common:levels.notSet"),
                  })}
                </p>
              )}
            </div>
            {canRemove &&
              !row.is_organiser &&
              ["confirmed", "offered", "waitlisted"].includes(row.status) && (
                <RemoveParticipant row={row} account={account} activity={activity} />
              )}
          </li>
        ))}
      </ul>
      {roster.isFetchNextPageError && (
        <p role="alert">{t(errorKey(roster.error, "activity:manage.failed"))}</p>
      )}
      {roster.hasNextPage && (
        <Button variant="outline" onClick={() => void roster.fetchNextPage()}>
          {t("activity:manage.more")}
        </Button>
      )}
    </div>
  );
}
