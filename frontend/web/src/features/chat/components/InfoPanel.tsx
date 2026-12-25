import { Bell, BellOff, CalendarDays, LogOut, MapPin } from "lucide-react";
import { matchLocale } from "@gatherx/i18n/metadata";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { Avatar } from "../../../components/ui/avatar";
import { Button } from "../../../components/ui/button";
import { notify } from "../../../components/ui/toast";
import { canShare } from "../../../lib/activity-links";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { usePersonName } from "../../../lib/person-name";
import { formatDateTime } from "../../../lib/time";
import type { Activity } from "../../activities/api";
import { useSession } from "../../auth/api";
import { privateKey } from "../../auth/session-cache";
import { ConfirmDialog } from "../../rsvp/components/ConfirmDialog";
import { attributionFrom } from "../../rsvp/attribution";
import { useRsvpAction } from "../../rsvp/hooks/useRsvpAction";
import { CopyLinkButton } from "../../share/components/CopyLinkButton";
import { chatKeys, setMute } from "../api";
import { isMuted, mutedForever } from "../timeline";

/**
 * Group details: the plan, Copy link (only where the activity has one to share), Mute, Leave (the
 * activity page's confirmation and hook) and a link to the activity. No Remind until reminders exist (W5) and no member list
 * (a member has no roster).
 */
export function InfoPanel({
  activity,
  mutedUntil,
  onLeft,
}: {
  activity: Activity;
  mutedUntil: string | null;
  onLeft: () => void;
}) {
  const { t, i18n } = useAppTranslation();
  const person = usePersonName();
  const locale = matchLocale([i18n.language]);
  const account = useSession().data?.id;
  const client = useQueryClient();
  const [asking, setAsking] = useState(false);
  const rsvp = activity.viewer?.rsvp ?? null;
  const { mutation } = useRsvpAction(activity, rsvp, attributionFrom(undefined));
  const muted = isMuted(mutedUntil, new Date());
  const canLeave = activity.viewer?.actions.includes("leave") ?? false;

  const mute = useMutation({
    mutationFn: () =>
      account
        ? setMute(client, account, activity.id, muted ? null : mutedForever(new Date()))
        : Promise.resolve(),
    onSuccess: () => {
      notify("success", t(muted ? "chat:panel.unmuted" : "chat:panel.muted"));
      void client.invalidateQueries({ queryKey: privateKey(account, ...chatKeys.all) });
    },
    onError: (cause) => notify("error", t(errorKey(cause, "chat:panel.muteFailed"))),
  });

  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="flex flex-col items-center gap-2 text-center">
        <Avatar name={activity.title} size="lg" />
        <h3 className="line-clamp-2 text-h3">{activity.title}</h3>
        {activity.organiser_name && (
          <p className="text-body text-text-muted">
            {t("chat:room.hostedBy", {
              name: person(activity.organiser_name, activity.organiser_deleted),
            })}
          </p>
        )}
      </div>

      <div
        className="flex flex-wrap justify-center gap-2"
        role="group"
        aria-label={t("chat:panel.actions")}
      >
        {canShare(activity, new Date()) && <CopyLinkButton slug={activity.public_slug} />}
        <Button
          variant="outline"
          aria-pressed={muted}
          aria-busy={mute.isPending || undefined}
          onClick={() => !mute.isPending && mute.mutate()}
        >
          {muted ? <BellOff aria-hidden="true" /> : <Bell aria-hidden="true" />}
          {t(muted ? "chat:panel.unmute" : "chat:panel.mute")}
        </Button>
      </div>

      <section className="flex flex-col gap-2 rounded-xl border border-border bg-surface-muted p-4 text-body">
        <h4 className="font-semibold">{t("chat:panel.plan")}</h4>
        <p className="flex items-start gap-2 text-text-muted">
          <CalendarDays aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{formatDateTime(activity.starts_at, locale)}</span>
        </p>
        <p className="flex items-start gap-2 text-text-muted">
          <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="break-words">{activity.venue.name}</span>
        </p>
        <Link
          to={`/a/${activity.public_slug}`}
          className="font-medium text-teal underline underline-offset-4"
        >
          {t("chat:panel.details")}
        </Link>
      </section>

      {canLeave && (
        <Button
          variant="outline"
          className="text-danger"
          onClick={() => !mutation.isPending && setAsking(true)}
        >
          <LogOut aria-hidden="true" />
          {t("chat:panel.leave")}
        </Button>
      )}
      <ConfirmDialog
        kind={asking ? "leave" : null}
        busy={mutation.isPending}
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          mutation.mutate("leave", {
            onSuccess: () => {
              notify("success", t("activity:bar.done.left"));
              onLeft();
            },
            onError: (cause) => notify("error", t(errorKey(cause, "errors:rsvp.failed"))),
          });
        }}
        returnFocus={() => undefined}
      />
    </div>
  );
}
