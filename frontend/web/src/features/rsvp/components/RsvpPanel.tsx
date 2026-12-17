import { matchLocale } from "@gatherx/i18n";
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router";
import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import type { Schemas } from "../../../lib/api";
import { cn } from "../../../lib/cn";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation, type TranslationKey } from "../../../lib/i18n";
import { formatDateTime } from "../../../lib/time";
import { phase } from "../../activities/activity-facts";
import type { Viewer } from "../../activities/hooks/useViewerRole";
import type { JoinAttribution, RsvpView } from "../api";
import { useRsvpAction, type RsvpAction } from "../hooks/useRsvpAction";

type Activity = Schemas["ActivityView"];
type Leave = "leave" | "waitlist" | "decline";

/**
 * The viewer's place on the activity page and what they can do about it (T-W3.02 plan, section
 * 6). One state at a time; a button shows only for an action the server listed in
 * `viewer.actions`, so this component decides nothing about permissions. Results go to a message
 * that takes focus (a live region), and a confirmation dialog returns focus to its trigger.
 */
export function RsvpPanel({
  activity,
  viewer,
  now,
  attribution,
}: {
  activity: Activity;
  viewer: Viewer;
  now: Date;
  attribution: JoinAttribution;
}) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const { mutation, refresh } = useRsvpAction(activity, viewer.rsvp, attribution);
  const [message, setMessage] = useState<{ key: TranslationKey; error: boolean } | null>(null);
  const [confirm, setConfirm] = useState<Leave | null>(null);
  const [offerEnded, setOfferEnded] = useState(false);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const leaveRef = useRef<HTMLButtonElement>(null);
  const manageHint = useId();

  useEffect(() => {
    if (message) messageRef.current?.focus();
  }, [message]);

  const can = (action: Schemas["ViewerAction"]) => viewer.actions.includes(action);
  const busy = mutation.isPending;

  function run(action: RsvpAction, done: (rsvp: RsvpView) => TranslationKey) {
    setMessage(null);
    mutation.mutate(action, {
      onSuccess: (rsvp) => setMessage({ key: done(rsvp), error: false }),
      onError: (cause) => setMessage({ key: errorKey(cause, "errors:rsvp.failed"), error: true }),
    });
  }

  const when = phase(activity, now);
  const role = viewer.role;
  let headline: string | null = null;
  if (when === "cancelled" || when === "ended") headline = t(`activity:place.${when}`);
  else if (role.kind === "host") headline = t("activity:place.host");
  else if (role.kind === "member") headline = t("activity:place.member");
  else if (role.kind === "waitlisted") headline = t("activity:place.waitlisted");
  else if (role.kind === "offered")
    headline = role.until
      ? t("activity:place.offered", { time: formatDateTime(role.until, locale) })
      : t("activity:place.offeredNoTime");
  else if (viewer.joinBlocked) headline = t(`activity:rsvp.blocked.${viewer.joinBlocked}`);

  const closed = when === "cancelled" || when === "ended";
  const offerOpen = role.kind === "offered" && !offerEnded && !closed;

  return (
    <section
      aria-label={t("activity:place.label")}
      className="flex flex-col gap-3 border-t border-border pt-4"
    >
      {headline && <p className="font-semibold text-text">{headline}</p>}

      {!closed && role.kind === "visitor" && viewer.joinBlocked === "email_not_verified" && (
        <Link
          to="/verify-email"
          className="inline-flex min-h-11 items-center font-medium text-text underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {t("activity:rsvp.verifyLink")}
        </Link>
      )}

      {role.kind === "offered" && role.until && !closed && (
        <OfferCountdown
          until={role.until}
          onEnd={() => {
            setOfferEnded(true);
            void refresh();
          }}
        />
      )}

      {!closed && (
        <div className="flex flex-col gap-2">
          {can("join") && (
            <Button
              aria-busy={busy}
              disabled={busy}
              onClick={() =>
                run("join", (rsvp) =>
                  rsvp.status === "waitlisted"
                    ? "activity:rsvp.done.waitlisted"
                    : "activity:rsvp.done.joined",
                )
              }
            >
              {t("activity:rsvp.join")}
            </Button>
          )}
          {can("join_waitlist") && (
            <>
              <Button
                aria-busy={busy}
                disabled={busy}
                onClick={() =>
                  run("join", (rsvp) =>
                    rsvp.status === "confirmed"
                      ? "activity:rsvp.done.joined"
                      : "activity:rsvp.done.waitlisted",
                  )
                }
              >
                {t("activity:rsvp.joinWaitlist")}
              </Button>
              <p className="text-sm text-text-muted tabular-nums">
                {t("activity:rsvp.waiting", { count: activity.waitlist_count })}
              </p>
            </>
          )}
          {offerOpen && can("accept_offer") && (
            <Button
              aria-busy={busy}
              disabled={busy}
              onClick={() => run("accept", () => "activity:rsvp.done.accepted")}
            >
              {t("activity:rsvp.accept")}
            </Button>
          )}
          {offerOpen && can("decline_offer") && (
            <Button
              ref={leaveRef}
              variant="outline"
              disabled={busy}
              onClick={() => setConfirm("decline")}
            >
              {t("activity:rsvp.decline")}
            </Button>
          )}
          {can("leave") && (role.kind === "member" || role.kind === "waitlisted") && (
            <Button
              ref={leaveRef}
              variant="outline"
              disabled={busy}
              onClick={() => setConfirm(role.kind === "member" ? "leave" : "waitlist")}
            >
              {t(role.kind === "member" ? "activity:rsvp.leave" : "activity:rsvp.leaveWaitlist")}
            </Button>
          )}
          {can("manage") && (
            <>
              <Button variant="outline" disabled aria-describedby={manageHint}>
                {t("activity:rsvp.manage")}
              </Button>
              <p id={manageHint} className="text-sm text-text-muted">
                {t("activity:rsvp.manageSoon")}
              </p>
            </>
          )}
        </div>
      )}

      <p
        ref={messageRef}
        role="status"
        tabIndex={-1}
        className={cn(
          "text-sm empty:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          message?.error ? "text-danger" : "text-text",
        )}
      >
        {message ? t(message.key) : ""}
      </p>

      <LeaveDialog
        kind={confirm}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={(kind) => {
          setConfirm(null);
          run("leave", () => LEFT[kind]);
        }}
        returnFocus={() => leaveRef.current?.focus()}
      />
    </section>
  );
}

const LEFT: Record<Leave, TranslationKey> = {
  leave: "activity:rsvp.done.left",
  waitlist: "activity:rsvp.done.leftWaitlist",
  decline: "activity:rsvp.done.declined",
};

/** "Leave this activity?" and its waitlist and offer variants. Nothing is sent until confirmed. */
function LeaveDialog({
  kind,
  busy,
  onCancel,
  onConfirm,
  returnFocus,
}: {
  kind: Leave | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (kind: Leave) => void;
  returnFocus: () => void;
}) {
  const { t } = useAppTranslation();
  // Keep the last kind while the dialog closes, so its text does not change mid-animation.
  const [shown, setShown] = useState<Leave>("leave");
  if (kind && kind !== shown) setShown(kind);
  return (
    <Dialog open={kind !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent
        closeLabel={t("common:close")}
        onCloseAutoFocus={(event) => {
          // The result message takes focus after a confirmed leave; otherwise the trigger does.
          event.preventDefault();
          returnFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t(`activity:rsvp.confirm.${shown}.title`)}</DialogTitle>
          <DialogDescription>{t(`activity:rsvp.confirm.${shown}.body`)}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            {t("activity:rsvp.confirm.stay")}
          </Button>
          <Button variant="danger" disabled={busy} onClick={() => onConfirm(shown)}>
            {t(`activity:rsvp.confirm.${shown}.action`)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** "1:04:09" or "4:09": hours, minutes and seconds left. */
export function clock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

/**
 * Time left to accept, every second. A timer is not a live region (role="timer" is polite-off),
 * so it is not read out each second. At zero it says the offer ended and asks the page to refetch:
 * the server's offer_expiry job decides what happened, the page never guesses.
 */
function OfferCountdown({ until, onEnd }: { until: string; onEnd: () => void }) {
  const { t } = useAppTranslation();
  const end = Date.parse(until);
  const [now, setNow] = useState(() => Date.now());
  const left = end - now;
  const ended = left <= 0;
  const onEndRef = useRef(onEnd);
  useEffect(() => {
    onEndRef.current = onEnd;
  });
  useEffect(() => {
    if (ended) {
      onEndRef.current();
      return;
    }
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [ended]);
  if (ended) return <p className="text-sm text-text-muted">{t("activity:rsvp.offerEnded")}</p>;
  return (
    <p role="timer" className="text-sm text-text-muted tabular-nums">
      {t("activity:rsvp.countdown", { time: clock(left) })}
    </p>
  );
}
