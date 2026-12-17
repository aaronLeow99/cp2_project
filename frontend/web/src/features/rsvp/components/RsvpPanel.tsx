import { matchLocale } from "@gatherx/i18n";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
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
import { notify } from "../../../components/ui/toast";
import type { Schemas } from "../../../lib/api";
import { cn } from "../../../lib/cn";
import { errorKey } from "../../../lib/errors";
import { formatPrice } from "../../../lib/format";
import { useAppTranslation, type TranslationKey } from "../../../lib/i18n";
import { formatDateTime } from "../../../lib/time";
import { phase, seatsLeft } from "../../activities/activity-facts";
import type { Viewer } from "../../activities/hooks/useViewerRole";
import type { JoinAttribution, RsvpView } from "../api";
import { useRsvpAction, type RsvpAction } from "../hooks/useRsvpAction";

type Activity = Schemas["ActivityView"];
type Confirm = "leave" | "decline";

/**
 * The activity page's bottom bar (T-W3.02), after the refined-mono Detail footer: one state at a
 * time (ui-spec Screen patterns), a bold line and a muted line on the left, the action on the
 * right. Below 768 px it floats above the phone navigation bar, clear of the home indicator; the
 * host's state stays in the page instead (owner, 2026-12-17).
 *
 * A button shows only for an action the server listed in `viewer.actions`, so nothing here decides
 * a permission. Results are toasts (success role="status", error role="alert"); focus stays where
 * it is. Leaving a confirmed place and declining an offer ask first; leaving the waitlist does not.
 */
export function RsvpPanel({
  activity,
  viewer,
  now,
  attribution,
  inviteToken,
  onInviteJoined,
}: {
  activity: Activity;
  viewer: Viewer;
  now: Date;
  attribution: JoinAttribution;
  inviteToken?: string;
  onInviteJoined?: () => void;
}) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const { mutation, refresh } = useRsvpAction(
    activity,
    viewer.rsvp,
    attribution,
    undefined,
    inviteToken,
  );
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [offerEnded, setOfferEnded] = useState(false);
  const [joining, setJoining] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);

  const can = (action: Schemas["ViewerAction"]) => viewer.actions.includes(action);
  const busy = mutation.isPending;

  // Busy buttons stay enabled (aria-disabled) so focus is not dropped to <body> mid-request;
  // run() and ask() ignore clicks until the request settles.
  function ask(kind: "leave" | "decline") {
    if (!busy) setConfirm(kind);
  }

  function run(action: RsvpAction, done: (rsvp: RsvpView) => TranslationKey) {
    if (mutation.isPending) return;
    setJoining(action !== "leave");
    mutation.mutate(action, {
      onSuccess: (rsvp) => {
        notify("success", t(done(rsvp)));
        if (action === "join") onInviteJoined?.();
      },
      onError: (cause) => notify("error", t(errorKey(cause, "errors:rsvp.failed"))),
      onSettled: () => setJoining(false),
    });
  }

  const when = phase(activity, now);
  const role = viewer.role;
  // The host's state stays in the page. Match the phone spacer to the bar as its text wraps.
  const floating = role.kind !== "host";
  const barRef = useRef<HTMLElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!floating || !barRef.current || !spacerRef.current) return;
    const bar = barRef.current;
    const spacer = spacerRef.current;
    const resize = () => {
      spacer.style.height = `${bar.offsetHeight}px`;
    };
    resize();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(resize);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [floating]);
  const price = formatPrice(activity.fee_minor_units, activity.currency);
  const priceLine = price ? t("activity:bar.perPerson", { price }) : t("activity:bar.free");
  const spinner = (label: string) => (
    <>
      <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
      {label}
    </>
  );
  const joinLabel = (label: string) =>
    busy && joining ? (
      spinner(t("activity:bar.joining"))
    ) : (
      <>
        {label}
        <ArrowRight aria-hidden="true" />
      </>
    );

  let title: string;
  let line: ReactNode = null;
  let actions: ReactNode = null;

  if (when === "cancelled") {
    title = t("activity:bar.cancelled");
    line = activity.cancellation_reason ?? t("activity:bar.cancelledLine");
  } else if (when === "ended") {
    title = t("activity:bar.ended");
  } else if (role.kind === "host") {
    title = t("activity:bar.host");
  } else if (role.kind === "member") {
    title = t("activity:bar.member");
    if (can("leave"))
      actions = (
        <Button
          ref={confirmRef}
          variant="outline"
          aria-disabled={busy || undefined}
          onClick={() => ask("leave")}
        >
          {t("activity:bar.leave")}
        </Button>
      );
  } else if (role.kind === "offered") {
    title = t("activity:bar.offered");
    const open = !offerEnded;
    line = (
      <>
        {role.until && (
          <span className="block">
            {t("activity:bar.reservedUntil", { time: formatDateTime(role.until, locale) })}
          </span>
        )}
        {role.until && (
          <OfferCountdown
            until={role.until}
            onEnd={() => {
              setOfferEnded(true);
              void refresh();
            }}
          />
        )}
      </>
    );
    if (open)
      actions = (
        <>
          {can("decline_offer") && (
            <Button
              ref={confirmRef}
              variant="outline"
              aria-disabled={busy || undefined}
              onClick={() => ask("decline")}
            >
              {t("activity:bar.decline")}
            </Button>
          )}
          {can("accept_offer") && (
            <Button
              aria-busy={busy}
              aria-disabled={busy || undefined}
              onClick={() => run("accept", () => "activity:bar.done.accepted")}
            >
              {joinLabel(t("activity:bar.accept"))}
            </Button>
          )}
        </>
      );
  } else if (role.kind === "waitlisted") {
    const position = viewer.rsvp?.position;
    title = position ? t("activity:bar.waitlistedAt", { position }) : t("activity:bar.waitlisted");
    if (can("leave"))
      actions = (
        <Button
          variant="outline"
          aria-busy={busy}
          aria-disabled={busy || undefined}
          onClick={() => run("leave", () => "activity:bar.done.leftWaitlist")}
        >
          {busy ? spinner(t("activity:bar.leaveWaitlist")) : t("activity:bar.leaveWaitlist")}
        </Button>
      );
  } else if (can("join")) {
    title = priceLine;
    line = t("activity:bar.spotsLeft", { count: seatsLeft(activity) });
    actions = (
      <Button
        aria-busy={busy}
        aria-disabled={busy || undefined}
        onClick={() =>
          run("join", (rsvp) =>
            rsvp.status === "waitlisted"
              ? "activity:bar.done.waitlisted"
              : "activity:bar.done.joined",
          )
        }
      >
        {joinLabel(t("activity:bar.join"))}
      </Button>
    );
  } else if (can("join_waitlist")) {
    title = priceLine;
    line = t("activity:bar.waitlistOpen");
    actions = (
      <Button
        aria-busy={busy}
        aria-disabled={busy || undefined}
        onClick={() =>
          run("join", (rsvp) =>
            rsvp.status === "confirmed"
              ? "activity:bar.done.joined"
              : "activity:bar.done.waitlisted",
          )
        }
      >
        {joinLabel(t("activity:bar.joinWaitlist"))}
      </Button>
    );
  } else {
    // A visitor who cannot join: say why, and the way on where there is one.
    switch (viewer.joinBlocked) {
      case "invite_required":
        title = t("activity:invites.required");
        break;
      case "email_not_verified":
        title = t("activity:bar.verify");
        actions = (
          <Button asChild variant="outline">
            <Link to="/verify-email">{t("activity:bar.verifyLink")}</Link>
          </Button>
        );
        break;
      case "level":
        title = t("activity:bar.level");
        break;
      case "full":
        title = t("activity:bar.full");
        line = t("activity:bar.fullLine");
        break;
      case "cancelled":
        title = t("activity:bar.cancelled");
        line = activity.cancellation_reason ?? t("activity:bar.cancelledLine");
        break;
      default:
        // Started, or a viewer with no action at all: registration is over for them.
        title = t("activity:bar.closed");
        line = t("activity:bar.closedLine");
        actions = (
          <Button asChild variant="outline">
            <Link to="/explore">{t("activity:bar.explore")}</Link>
          </Button>
        );
    }
  }

  if (can("manage")) {
    actions = (
      <Button asChild variant="outline">
        <Link to={`/a/${activity.public_slug}/manage`}>{t("activity:manage.action")}</Link>
      </Button>
    );
  }

  return (
    <>
      <section
        ref={barRef}
        aria-label={t("activity:bar.label")}
        className={cn(
          "flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-xl px-5 py-4",
          floating
            ? // Phone: a glass bar above the navigation bar. From 768 px: a solid bar in the page.
              "max-md:glass max-md:fixed max-md:inset-x-3 max-md:bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+4.5rem)] max-md:z-30 max-md:gap-x-2 max-md:px-3.5 max-md:py-3 max-md:shadow-float md:border md:border-border md:bg-surface-muted"
            : "border border-border bg-surface-muted",
        )}
      >
        <div className="flex min-w-0 flex-auto flex-col gap-0.5">
          <p className="font-semibold break-words text-text">{title}</p>
          {line && <div className="text-sm break-words text-text-muted">{line}</div>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
      </section>
      {floating && <div ref={spacerRef} aria-hidden="true" className="md:hidden" />}

      <ConfirmDialog
        kind={confirm}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={(kind) => {
          setConfirm(null);
          run("leave", () =>
            kind === "leave" ? "activity:bar.done.left" : "activity:bar.done.declined",
          );
        }}
        returnFocus={() => confirmRef.current?.focus()}
      />
    </>
  );
}

/**
 * "Leave this activity?" and "Decline this spot?": both cannot be undone, so nothing is sent until
 * confirmed. The body lists only consequences that exist today (ui-spec: confirm dialog listing
 * consequences). Closing returns focus to the button that opened it.
 */
function ConfirmDialog({
  kind,
  busy,
  onCancel,
  onConfirm,
  returnFocus,
}: {
  kind: Confirm | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (kind: Confirm) => void;
  returnFocus: () => void;
}) {
  const { t } = useAppTranslation();
  // Keep the last kind while the dialog closes, so its text does not change mid-animation.
  const [shown, setShown] = useState<Confirm>("leave");
  if (kind && kind !== shown) setShown(kind);
  return (
    <Dialog open={kind !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent
        closeLabel={t("common:close")}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t(`activity:bar.confirm.${shown}.title`)}</DialogTitle>
          <DialogDescription>{t(`activity:bar.confirm.${shown}.body`)}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            {t(`activity:bar.confirm.${shown}.stay`)}
          </Button>
          <Button variant="danger" disabled={busy} onClick={() => onConfirm(shown)}>
            {t(`activity:bar.confirm.${shown}.action`)}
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
  if (ended) return <span className="block">{t("activity:bar.offerEnded")}</span>;
  return (
    <span role="timer" className="block tabular-nums">
      {t("activity:bar.countdown", { time: clock(left) })}
    </span>
  );
}
