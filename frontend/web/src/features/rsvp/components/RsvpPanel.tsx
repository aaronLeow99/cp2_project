import { matchLocale } from "@gatherx/i18n/metadata";
import { ArrowRight } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Link } from "react-router";
import { useOverlay } from "../../../lib/overlay-history";
import { Button } from "../../../components/ui/button";
import { notify } from "../../../components/ui/toast";
import type { Schemas } from "../../../lib/api";
import { cn } from "../../../lib/cn";
import { errorKey } from "../../../lib/errors";
import { formatPrice } from "../../../lib/format";
import { useAppTranslation, type TranslationKey } from "../../../lib/i18n";
import { formatDateTime } from "../../../lib/time";
import { phase, seatsLeft, type RsvpLevel } from "../../activities/activity-facts";
import type { Viewer } from "../../activities/hooks/useViewerRole";
import type { JoinAttribution, RsvpView } from "../api";
import { useRsvpAction, type RsvpAction } from "../hooks/useRsvpAction";
import { ConfirmDialog, type Confirm } from "./ConfirmDialog";
import { LevelDialog, LevelStep, type LevelDialogMode } from "./LevelDialog";

type Activity = Schemas["ActivityView"];

/**
 * The activity page's bottom bar (T-W3.02), after the refined-mono Detail footer: one state at a
 * time (ui-spec Screen patterns), a bold line and a muted line on the left, the action on the
 * right. Below 768 px it floats above the phone navigation bar, clear of the home indicator; the
 * host's state stays in the page instead (owner, 2026-12-17).
 *
 * A button shows only for an action the server listed in `viewer.actions`, so nothing here decides
 * a permission. Results are toasts (success role="status", error role="alert"); focus stays where
 * it is. Leaving a confirmed place and declining an offer ask first; leaving the waitlist does not.
 *
 * Where the category asks for a level (`asksLevel`), joining and the waitlist first ask the
 * participant's own level (LevelDialog), and a member or someone waiting sees it with a way to
 * change it until the start. The level never blocks anything (ADR 0026 decision 4).
 *
 * `place="panel"` is the foot of the activity panel (ui-spec 7.2): the same state with its one main
 * action. Leaving, declining and changing the level are on the full page. Choosing a level takes the
 * place of the panel's content (`onStep`), never a second dialog.
 *
 * When the server confirms a place, one ring closes on the button that was pressed (ui-spec 3.7).
 */
export function RsvpPanel({
  activity,
  viewer,
  now,
  attribution,
  inviteToken,
  onInviteJoined,
  offerCardShown = false,
  asksLevel = false,
  place = "page",
  onStep,
}: {
  activity: Activity;
  viewer: Viewer;
  now: Date;
  attribution: JoinAttribution;
  inviteToken?: string;
  /** Ends the invitation preview. False when its page is no longer open: then nothing is said. */
  onInviteJoined?: () => boolean;
  /** The `?offer=1` card above has its own Accept: the bar leaves it out (Decline stays). */
  offerCardShown?: boolean;
  /** The category asks a participant for their own level (the activity's `asks_level`). */
  asksLevel?: boolean;
  place?: "page" | "panel";
  /** In the panel: whether the level is being chosen, so the rest makes way. */
  onStep?: (open: boolean) => void;
}) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  // A join from an invitation that finds a place ends the preview, and the page then loads the
  // detail: this panel may be replaced before the request's own callbacks run, so the join's
  // message is said when the place is found, once.
  const inviteReply = useRef<{ done: (rsvp: RsvpView) => TranslationKey; told: boolean } | null>(
    null,
  );
  const {
    mutation,
    level: levelChange,
    refresh,
  } = useRsvpAction(
    activity,
    viewer.rsvp,
    attribution,
    undefined,
    inviteToken
      ? {
          token: inviteToken,
          onPlace: (joined, refusal) => {
            const open = onInviteJoined?.() ?? true;
            const reply = inviteReply.current;
            if (!reply || reply.told) return;
            reply.told = true;
            // The answer belongs to this activity: another one's page does not show it.
            if (!open) return;
            if (joined) notify("success", t(reply.done(joined)));
            else notify("error", t(errorKey(refusal, "errors:rsvp.failed")));
          },
        }
      : undefined,
  );
  const confirm = useOverlay<Confirm>();
  const [offerEnded, setOfferEnded] = useState(false);
  const [joining, setJoining] = useState(false);
  /** Where the pressed button was, for the ring: the bar has changed by the time a join is done. */
  const [ring, setRing] = useState<CSSProperties | null>(null);
  const barRef = useRef<HTMLElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  /** The level is chosen in a dialog on the page, and in the place of the content in the panel. */
  const levelDialog = useOverlay<LevelDialogMode>();
  const [levelStep, setLevelStep] = useState<LevelDialogMode | null>(null);
  const levelRef = useRef<HTMLButtonElement>(null);
  const onPage = place === "page";
  /** In the panel the button is not there while the level is chosen: it takes the focus back after. */
  const stepClosed = useRef(false);
  const step = (mode: LevelDialogMode | null) => {
    if (onPage) return mode ? levelDialog.show(mode) : levelDialog.finish();
    setLevelStep(mode);
    stepClosed.current = mode === null;
    onStep?.(mode !== null);
  };
  useEffect(() => {
    if (levelStep !== null || !stepClosed.current) return;
    stepClosed.current = false;
    (levelRef.current ?? barRef.current)?.focus();
  }, [levelStep]);

  const can = (action: Schemas["ViewerAction"]) => viewer.actions.includes(action);
  const busy = mutation.isPending;

  // Busy buttons stay enabled (aria-disabled) so focus is not dropped to <body> mid-request;
  // run() and ask() ignore clicks until the request settles.
  function ask(kind: "leave" | "decline") {
    if (!busy) confirm.show(kind);
  }

  function run(
    action: RsvpAction,
    done: (rsvp: RsvpView) => TranslationKey,
    level: RsvpLevel | null = null,
  ) {
    if (mutation.isPending) return;
    setJoining(action !== "leave");
    setRing(null);
    let spot = joinSpot(barRef.current);
    // In the panel the bar comes back on the next frame, after the level was chosen.
    if (!spot) requestAnimationFrame(() => (spot = joinSpot(barRef.current)));
    const reply = action === "join" && inviteToken ? { done, told: false } : null;
    inviteReply.current = reply;
    mutation.mutate(action === "join" ? { action, level } : action, {
      onSuccess: (rsvp) => {
        if (action !== "leave" && rsvp.status === "confirmed") setRing(spot);
        if (!reply?.told) notify("success", t(done(rsvp)));
        if (action === "join") onInviteJoined?.();
      },
      onError: (cause) => {
        if (!reply?.told) notify("error", t(errorKey(cause, "errors:rsvp.failed")));
      },
      onSettled: () => setJoining(false),
    });
  }

  const when = phase(activity, now);
  const role = viewer.role;
  // The participant's own level, shown to them where the category asks; "Not set" for an RSVP
  // from before levels. They may change it until the start.
  const mine = viewer.rsvp?.level ?? null;
  const levelLine =
    asksLevel && viewer.rsvp && role.kind !== "host"
      ? t("activity:bar.yourLevel", {
          level: t(mine ? `common:levels.${mine}` : "common:levels.notSet"),
        })
      : null;
  const changeLevel = levelLine !== null && when === "upcoming" && activity.status === "published";
  const changeButton = onPage && changeLevel && (
    <Button
      ref={levelRef}
      variant="outline"
      aria-disabled={busy || levelChange.isPending || undefined}
      onClick={() => !busy && step("change")}
    >
      {t("activity:bar.changeLevel")}
    </Button>
  );
  /** Join or the waitlist: ask the level first where the category asks for one. */
  function startJoin(mode: "join" | "waitlist", done: (rsvp: RsvpView) => TranslationKey) {
    if (busy) return;
    if (asksLevel) step(mode);
    else run("join", done);
  }
  // What a join holds now: a retried join may find the viewer queued or already offered a spot.
  const joined = (rsvp: RsvpView): TranslationKey =>
    rsvp.status === "waitlisted"
      ? "activity:bar.done.waitlisted"
      : rsvp.status === "offered"
        ? "activity:bar.done.offered"
        : "activity:bar.done.joined";
  // The host's state stays in the page. Match the phone spacer to the bar as its text wraps.
  const floating = onPage && role.kind !== "host";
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
  const joinLabel = (label: string) => (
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
    line = levelLine;
    actions = (
      <>
        {changeButton}
        {onPage && can("leave") && (
          <Button
            ref={confirmRef}
            variant="outline"
            aria-busy={busy}
            aria-disabled={busy || undefined}
            onClick={() => ask("leave")}
          >
            {t("activity:bar.leave")}
          </Button>
        )}
      </>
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
        {levelLine && <span className="block">{levelLine}</span>}
      </>
    );
    if (open)
      actions = (
        <>
          {onPage && can("decline_offer") && (
            <Button
              ref={confirmRef}
              variant="outline"
              aria-busy={busy && !joining}
              aria-disabled={busy || undefined}
              onClick={() => ask("decline")}
            >
              {t("activity:bar.decline")}
            </Button>
          )}
          {can("accept_offer") && !offerCardShown && (
            <Button
              data-join
              aria-busy={busy && joining}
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
    line = levelLine;
    actions = (
      <>
        {changeButton}
        {onPage && can("leave") && (
          <Button
            variant="outline"
            aria-busy={busy}
            aria-disabled={busy || undefined}
            onClick={() => run("leave", () => "activity:bar.done.leftWaitlist")}
          >
            {t("activity:bar.leaveWaitlist")}
          </Button>
        )}
      </>
    );
  } else if (can("join")) {
    title = priceLine;
    line = t("activity:bar.spotsLeft", { count: seatsLeft(activity) });
    actions = (
      <Button
        ref={levelRef}
        data-join
        aria-busy={busy}
        aria-disabled={busy || undefined}
        onClick={() => startJoin("join", joined)}
      >
        {joinLabel(t("activity:bar.join"))}
      </Button>
    );
  } else if (can("join_waitlist")) {
    title = priceLine;
    line = t("activity:bar.waitlistOpen");
    actions = (
      <Button
        ref={levelRef}
        data-join
        aria-busy={busy}
        aria-disabled={busy || undefined}
        onClick={() => startJoin("waitlist", joined)}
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
      case "full":
        title = t("activity:bar.full");
        line = t("activity:bar.fullLine");
        break;
      case "cancelled":
        title = t("activity:bar.cancelled");
        line = activity.cancellation_reason ?? t("activity:bar.cancelledLine");
        break;
      default:
        // Started, or a viewer with no action at all: registration is over for them. It can still
        // be open to others when the host has removed this one.
        title = t(
          viewer.joinBlocked === "removed" ? "activity:manage.blocked" : "activity:bar.closed",
        );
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

  /** The level was chosen: join with it, or save it. */
  function chooseLevel(level: RsvpLevel) {
    if (onPage && levelDialog.data === "change") {
      levelChange.mutate(level, {
        onSuccess: () => {
          step(null);
          notify("success", t("activity:levelPicker.saved"));
        },
        onError: (cause) => notify("error", t(errorKey(cause, "activity:levelPicker.failed"))),
      });
      return;
    }
    step(null);
    run("join", joined, level);
  }

  if (levelStep)
    return (
      <LevelStep
        mode={levelStep}
        activityLevel={activity.level}
        initial={viewer.lastLevel}
        busy={busy}
        onCancel={() => step(null)}
        onConfirm={chooseLevel}
      />
    );

  return (
    <>
      <section
        ref={barRef}
        tabIndex={onPage ? undefined : -1}
        data-fixed-bar={floating || undefined}
        aria-label={t("activity:bar.label")}
        className={cn(
          "relative flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-4",
          onPage ? "rounded-lg" : "shrink-0 border-t border-border focus:outline-none",
          !onPage
            ? undefined
            : floating
              ? // Phone: a glass bar above the navigation bar. From 768 px: a solid bar in the page.
                "max-md:glass max-md:fixed max-md:inset-x-3 max-md:bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+4.5rem)] max-md:z-30 max-md:gap-x-2 max-md:px-3.5 max-md:py-3 max-md:shadow-float md:border md:border-border md:bg-surface-muted"
              : "border border-border bg-surface-muted",
        )}
      >
        <div className="flex min-w-0 flex-auto flex-col gap-0.5">
          <p className="font-semibold break-words text-text">{title}</p>
          {line && <div className="text-meta break-words text-text-muted">{line}</div>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
        {ring && (
          <span
            aria-hidden="true"
            data-join-ring
            className="join-ring"
            style={ring}
            onAnimationEnd={() => setRing(null)}
          />
        )}
      </section>
      {floating && <div ref={spacerRef} aria-hidden="true" className="md:hidden" />}

      <ConfirmDialog
        overlay={confirm}
        busy={busy}
        onConfirm={(kind) =>
          run("leave", () =>
            kind === "leave" ? "activity:bar.done.left" : "activity:bar.done.declined",
          )
        }
        returnFocus={() => confirmRef.current?.focus()}
      />
      <LevelDialog
        overlay={levelDialog}
        activityLevel={activity.level}
        initial={levelDialog.data === "change" ? (mine ?? viewer.lastLevel) : viewer.lastLevel}
        busy={busy || levelChange.isPending}
        onConfirm={chooseLevel}
        returnFocus={() => levelRef.current?.focus()}
      />
    </>
  );
}

/** The join button's place inside the bar; null when there is none, as after a retry. */
function joinSpot(bar: HTMLElement | null): CSSProperties | null {
  const button = bar?.querySelector<HTMLElement>("[data-join]");
  if (!bar || !button) return null;
  const [outer, inner] = [bar.getBoundingClientRect(), button.getBoundingClientRect()];
  return {
    // Positioned from inside the bar's border.
    left: inner.left - outer.left - bar.clientLeft,
    top: inner.top - outer.top - bar.clientTop,
    width: inner.width,
    height: inner.height,
  };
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
