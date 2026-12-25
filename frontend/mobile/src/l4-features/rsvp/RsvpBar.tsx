// The activity screen's fixed action bar (ui-spec 7.4), after the web's RsvpPanel: one state at a
// time, a bold line and a muted line, then the actions. A button shows only for an action the server
// listed in `viewer.actions`, so nothing here decides a permission. Joining is never optimistic: the
// button waits and the result is a message once the server answers. Leaving a confirmed place and
// declining an offer ask first; leaving the waitlist does not.
import { formatPrice } from "@gatherx/i18n/format";
import { formatDateTime } from "@gatherx/i18n/time";
import { router } from "expo-router";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button } from "../../l1-controls";
import { ConfirmSheet } from "../../l2-compositions";
import { phase, seatsLeft, type RsvpLevel } from "../../lib/activity-facts";
import { clock } from "../../lib/clock";
import { errorKey, type TranslationKey } from "../../lib/errors";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { notify } from "../../lib/toast-store";
import { viewerOf, type ViewerAction } from "../../lib/viewer";
import type { RsvpView } from "./api";
import type { JoinAttribution } from "./attribution";
import { LevelSheet, type LevelMode } from "./LevelSheet";
import { useRsvpAction, type RsvpRequest } from "./use-rsvp-action";

type Confirm = "leave" | "decline";

/** What a join holds now: a retried join may find the viewer queued or already offered a spot. */
function joinedKey(rsvp: RsvpView): TranslationKey {
  if (rsvp.status === "waitlisted") return "activity:bar.done.waitlisted";
  if (rsvp.status === "offered") return "activity:bar.done.offered";
  return "activity:bar.done.joined";
}

/** The viewer's own level is asked before a join; `confirm` then joins with it. */
export type LevelQuestion = { mode: LevelMode; initial: RsvpLevel | null; confirm: (level: RsvpLevel) => void };

type Props = {
  activity: Activity;
  now: Date;
  attribution: JoinAttribution;
  /**
   * The foot of the activity's sheet (ui-spec 7.2), after the web's `place="panel"`: the same state with
   * its one main action. Leaving, declining and changing the level are on the full page. The level takes
   * the place of the sheet's content, never a second sheet, and the sheet closes before another screen opens.
   */
  inSheet?: { onAskLevel: (question: LevelQuestion) => void; onLeave: () => void };
  /** Set while the screen shows an invitation; `onJoined` ends it, and says if the screen is still open. */
  invite?: { token: string; onJoined: () => boolean };
};

export function RsvpBar({ activity, now, attribution, inSheet, invite }: Props) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { space } = useTheme();
  const viewer = viewerOf(activity);
  // A join from an invitation that finds a place ends the preview, which may replace this bar before
  // the request's own callbacks run: the message is said when the place is found, once.
  const told = useRef(false);
  const { mutation, level: levelChange, refresh } = useRsvpAction(
    activity,
    viewer.rsvp,
    attribution,
    invite && {
      token: invite.token,
      onPlace: (joined, refusal) => {
        const open = invite.onJoined();
        told.current = true;
        if (!open) return;
        if (joined) notify("success", t(joinedKey(joined)));
        else notify("error", t(errorKey(refusal, "errors:rsvp.failed")));
      },
    },
  );
  const [confirm, setConfirm] = useState<{ kind: Confirm; open: boolean }>({ kind: "leave", open: false });
  const [picker, setPicker] = useState<{ mode: LevelMode; open: boolean; opened: number }>({ mode: "join", open: false, opened: 0 });
  /** The offer whose countdown reached zero on this phone; the server decides what happened to it. */
  const [endedOffer, setEndedOffer] = useState<string | null>(null);

  const can = (action: ViewerAction) => viewer.actions.includes(action);
  const busy = mutation.isPending;
  const role = viewer.role;
  const when = phase(activity, now);
  const mine = viewer.rsvp?.level ?? null;

  function run(request: RsvpRequest, done: (rsvp: RsvpView) => TranslationKey) {
    if (busy) return;
    told.current = false;
    mutation.mutate(request, {
      onSuccess: (rsvp) => {
        if (!told.current) notify("success", t(done(rsvp)));
      },
      onError: (cause) => {
        if (!told.current) notify("error", t(errorKey(cause, "errors:rsvp.failed")));
      },
    });
  }
  const openPicker = (mode: LevelMode) => {
    if (inSheet) return inSheet.onAskLevel({ mode, initial: viewer.lastLevel, confirm: (level) => run({ action: "join", level }, joinedKey) });
    levelChange.reset();
    setPicker(({ opened }) => ({ mode, open: true, opened: opened + 1 }));
  };
  const closePicker = () => setPicker((state) => ({ ...state, open: false }));
  /** Join or the waitlist: ask the level first where the category asks for one. */
  const startJoin = (mode: "join" | "waitlist") => {
    if (busy) return;
    if (activity.asks_level) openPicker(mode);
    else run({ action: "join", level: null }, joinedKey);
  };
  const go = (open: () => void) => {
    inSheet?.onLeave();
    open();
  };
  const confirmLevel = (level: RsvpLevel) => {
    if (picker.mode !== "change") {
      closePicker();
      run({ action: "join", level }, joinedKey);
      return;
    }
    if (levelChange.isPending) return;
    levelChange.mutate(level, {
      onSuccess: () => {
        closePicker();
        notify("success", t("activity:levelPicker.saved"));
      },
    });
  };

  // The participant's own level, shown to them where the category asks; "Not set" for an RSVP from
  // before levels. They may change it until the start.
  const levelLine =
    activity.asks_level && viewer.rsvp && role.kind !== "host"
      ? t("activity:bar.yourLevel", { level: t(mine ? `common:levels.${mine}` : "common:levels.notSet") })
      : null;
  const onPage = !inSheet;
  const changeButton = onPage && levelLine !== null && when === "upcoming" && activity.status === "published" && (
    <Button variant="outline" label={t("activity:bar.changeLevel")} disabled={busy} onPress={() => openPicker("change")} />
  );
  const price = formatPrice(activity.fee_minor_units, activity.currency);
  const priceLine = price ? t("activity:bar.perPerson", { price }) : t("activity:bar.free");

  const openChat = (variant: "primary" | "outline") => (
    <Button
      variant={variant}
      accessibilityRole="link"
      label={t("app:activity.openChat")}
      onPress={() => go(() => router.push({ pathname: "/chat/[id]", params: { id: activity.id } }))}
    />
  );
  const manageButton = can("manage") && (
    <Button
      variant="outline"
      accessibilityRole="link"
      label={t("activity:manage.action")}
      onPress={() => go(() => router.push({ pathname: "/manage/[id]", params: { id: activity.id } }))}
    />
  );
  const inGroup = activity.status !== "draft" && (role.kind === "host" || role.kind === "member");

  let title: string;
  let lines: ReactNode[] = [];
  let actions: ReactNode = null;

  if (when === "cancelled") {
    title = t("activity:bar.cancelled");
    lines = [activity.cancellation_reason ?? t("activity:bar.cancelledLine")];
    actions = (manageButton || (onPage && inGroup)) && (
      <>
        {manageButton}
        {onPage && inGroup && openChat("outline")}
      </>
    );
  } else if (when === "ended") {
    title = t("activity:bar.ended");
    actions = (manageButton || (onPage && inGroup)) && (
      <>
        {manageButton}
        {onPage && inGroup && openChat("outline")}
      </>
    );
  } else if (role.kind === "host") {
    title = t("activity:bar.host");
    actions = (
      <>
        {manageButton}
        {onPage && inGroup && openChat("primary")}
      </>
    );
  } else if (role.kind === "member") {
    title = t("activity:bar.member");
    lines = [levelLine];
    actions = (
      <>
        {openChat("primary")}
        {changeButton}
        {onPage && can("leave") && (
          <Button variant="outline" label={t("activity:bar.leave")} pending={busy} onPress={() => setConfirm({ kind: "leave", open: true })} />
        )}
      </>
    );
  } else if (role.kind === "offered") {
    title = t("activity:bar.offered");
    const until = role.until;
    const ended = until !== null && endedOffer === until;
    lines = [until && t("activity:bar.reservedUntil", { time: formatDateTime(until, locale) }), levelLine];
    actions = (
      <>
        {until && (
          <OfferCountdown
            key={until}
            until={until}
            onEnd={() => {
              setEndedOffer(until);
              void refresh();
            }}
          />
        )}
        {onPage && !ended && openChat("outline")}
        {onPage && !ended && can("decline_offer") && (
          <Button variant="outline" label={t("activity:bar.decline")} disabled={busy} onPress={() => setConfirm({ kind: "decline", open: true })} />
        )}
        {!ended && can("accept_offer") && (
          <Button
            variant="primary"
            label={t("activity:bar.accept")}
            pending={busy}
            onPress={() => run({ action: "accept" }, () => "activity:bar.done.accepted")}
          />
        )}
      </>
    );
  } else if (role.kind === "waitlisted") {
    const position = viewer.rsvp?.position;
    title = position ? t("activity:bar.waitlistedAt", { position }) : t("activity:bar.waitlisted");
    lines = [levelLine];
    actions = onPage && (
      <>
        {changeButton}
        {can("leave") && (
          <Button
            variant="outline"
            label={t("activity:bar.leaveWaitlist")}
            pending={busy}
            onPress={() => run({ action: "leave" }, () => "activity:bar.done.leftWaitlist")}
          />
        )}
      </>
    );
  } else if (can("join")) {
    title = priceLine;
    lines = [t("activity:bar.spotsLeft", { count: seatsLeft(activity) })];
    actions = <Button variant="primary" label={t("activity:bar.join")} pending={busy} onPress={() => startJoin("join")} />;
  } else if (can("join_waitlist")) {
    title = priceLine;
    lines = [t("activity:bar.waitlistOpen")];
    actions = <Button variant="primary" label={t("activity:bar.joinWaitlist")} pending={busy} onPress={() => startJoin("waitlist")} />;
  } else {
    // A visitor who cannot join: say why, and the way on where there is one.
    switch (viewer.joinBlocked) {
      case "invite_required":
        title = t("activity:invites.required");
        break;
      case "email_not_verified":
        // The banner above sends the link again.
        title = t("activity:bar.verify");
        break;
      case "full":
        title = t("activity:bar.full");
        lines = [t("activity:bar.fullLine")];
        break;
      case "cancelled":
        title = t("activity:bar.cancelled");
        lines = [activity.cancellation_reason ?? t("activity:bar.cancelledLine")];
        break;
      default:
        // Started, or a viewer with no action at all: registration is over for them.
        title = t("activity:bar.closed");
        lines = [t("activity:bar.closedLine")];
        actions = <Button variant="outline" accessibilityRole="link" label={t("activity:bar.explore")} onPress={() => go(() => router.dismissTo("/explore"))} />;
    }
  }

  const change = picker.mode === "change";
  return (
    <>
      <View accessibilityLabel={t("activity:bar.label")} style={{ paddingHorizontal: space.xl, paddingVertical: space.md, gap: space.md }}>
        <View accessibilityLiveRegion="polite">
          <AppText variant="card">{title}</AppText>
          {lines.map((line, index) => (line ? <AppText key={index} variant="muted">{line}</AppText> : null))}
        </View>
        {actions && <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm }}>{actions}</View>}
      </View>
      <ConfirmSheet
        visible={confirm.open}
        title={t(`activity:bar.confirm.${confirm.kind}.title`)}
        body={t(`activity:bar.confirm.${confirm.kind}.body`)}
        action={t(`activity:bar.confirm.${confirm.kind}.action`)}
        stay={t(`activity:bar.confirm.${confirm.kind}.stay`)}
        onStay={() => setConfirm((state) => ({ ...state, open: false }))}
        onConfirm={() => {
          setConfirm((state) => ({ ...state, open: false }));
          run({ action: "leave" }, () => (confirm.kind === "leave" ? "activity:bar.done.left" : "activity:bar.done.declined"));
        }}
      />
      <LevelSheet
        key={picker.opened}
        visible={picker.open}
        mode={picker.mode}
        activityLevel={activity.level}
        initial={change ? (mine ?? viewer.lastLevel) : viewer.lastLevel}
        busy={levelChange.isPending}
        error={change && levelChange.isError ? t(errorKey(levelChange.error, "activity:levelPicker.failed")) : ""}
        onClose={closePicker}
        onConfirm={confirmLevel}
      />
    </>
  );
}

/**
 * Time left to accept, every second; not announced each second. At zero it says the offer ended and
 * asks the screen to refetch: the server decides what happened, the screen never guesses.
 */
function OfferCountdown({ until, onEnd }: { until: string; onEnd: () => void }) {
  const { t } = useAppTranslation();
  const end = Date.parse(until);
  const [now, setNow] = useState(() => Date.now());
  const ended = now >= end;
  const finish = useEffectEvent(onEnd);
  useEffect(() => {
    if (ended) {
      finish();
      return;
    }
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ended]);
  return (
    <AppText variant="muted" style={{ flexBasis: "100%", fontVariant: ["tabular-nums"] }}>
      {ended ? t("activity:bar.offerEnded") : t("activity:bar.countdown", { time: clock(end - now) })}
    </AppText>
  );
}
