import { matchLocale } from "@gatherx/i18n/metadata";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { createElement, useState } from "react";
import { Link } from "react-router";
import { Button } from "../../../components/ui/button";
import { notify } from "../../../components/ui/toast";
import { cn } from "../../../lib/cn";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation, type TranslationKey } from "../../../lib/i18n";
import { formatDateTime, formatDay, formatTime } from "../../../lib/time";
import { useSession } from "../../auth/api";
import { dayKey } from "../../chat/timeline";
import { useRsvpAction } from "../../rsvp/hooks/useRsvpAction";
import { openNotification, refreshNotifications, type NotificationItem } from "../api";
import { asksAttendance, kindIcon, useKindLine } from "../kind";

/** Away from the activity page there is no place to check here: say where to look instead. */
const OFF_PAGE: Partial<Record<TranslationKey, TranslationKey>> = {
  "errors:rsvp.retryChanged": "errors:rsvp.retryChangedOffPage",
  "errors:rsvp.checkPlace": "errors:rsvp.checkPlaceOffPage",
};
const offPage = (key: TranslationKey) => OFF_PAGE[key] ?? key;

/**
 * Accepts the offer an RSVP holds, through the same endpoint and hook as the activity page's bar.
 * Used by a list row and by the offer pop-up. Never optimistic: the lists read again afterwards.
 */
export function AcceptOfferButton({
  activityId,
  rsvpId,
  version,
  onAccepted,
}: {
  activityId: string;
  rsvpId: string;
  version: number;
  onAccepted?: () => void;
}) {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const account = useSession().data?.id;
  // The hook needs the activity only to join; accepting uses the RSVP's own id and version.
  const { mutation } = useRsvpAction(
    { id: activityId, version: 0 },
    { id: rsvpId, version },
    { source: "other" },
  );
  const busy = mutation.isPending;
  // mutateAsync, not the callbacks of mutate(): the lists read again before the answer is
  // handed back, and the pop-up's row is gone by then, taking its callbacks with it.
  async function accept() {
    if (mutation.isPending) return;
    try {
      await mutation.mutateAsync("accept");
    } catch (cause) {
      notify("error", t(offPage(errorKey(cause, "errors:rsvp.failed"))));
      return;
    }
    notify("success", t("notifications:offer.accepted"));
    void refreshNotifications(client, account);
    onAccepted?.();
  }
  return (
    <Button
      size="sm"
      aria-busy={busy}
      aria-disabled={busy || undefined}
      onClick={() => void accept()}
    >
      {t("notifications:offer.accept")}
      <ArrowRight aria-hidden="true" />
    </Button>
  );
}

/**
 * One notification. Opening it marks it read and goes to the activity (an offer's link adds
 * `?offer=1`, so the page shows the card). One that asks the host who came goes to the attendance
 * in Manage. A notification about an offer that is still open to this account also carries the
 * Accept button; once it is not open, it says so.
 */
export function NotificationRow({ item, account }: { item: NotificationItem; account: string }) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const client = useQueryClient();
  const line = useKindLine();
  const unread = item.read_at === null;
  const isOffer = item.kind === "rsvp_offer";
  const attendance = asksAttendance(item.kind);
  const page = `/a/${item.activity.public_slug}`;
  const starts = formatDateTime(item.activity.starts_at, locale);
  const [accepted, setAccepted] = useState(false);
  const today = dayKey(item.created_at) === dayKey(new Date());

  function opened() {
    if (!unread) return;
    void openNotification(client, account, item.id).then((ok) => {
      if (ok) void refreshNotifications(client, account);
    });
  }

  return (
    <li className="flex flex-col gap-2 rounded-xl p-3 hover:bg-surface-muted">
      <Link
        to={attendance ? `${page}/manage?tab=attendance` : isOffer ? `${page}?offer=1` : page}
        onClick={opened}
        className="pressable flex items-start gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <span
          aria-hidden="true"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary"
        >
          {createElement(kindIcon(item.kind), { className: "size-5" })}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className={cn("text-label break-words", unread && "font-semibold")}>
            {line(item.kind, item.activity.title)}
            {unread && <span className="sr-only"> {t("notifications:unread")}</span>}
          </span>
          <span className="text-small text-text-muted">
            {/* That activity is over, so "Starts" would be wrong. */}
            {attendance ? starts : t("notifications:when", { time: starts })}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <time dateTime={item.created_at} className="text-small text-text-muted">
            {today ? formatTime(item.created_at, locale) : formatDay(item.created_at, locale)}
          </time>
          {unread && <span aria-hidden="true" className="size-2.5 rounded-full bg-teal" />}
        </span>
      </Link>
      {isOffer && accepted && (
        <p role="status" className="pl-13 text-body">
          {t("notifications:offer.accepted")}
        </p>
      )}
      {isOffer && !accepted && item.offer && (
        <div className="flex flex-wrap items-center justify-between gap-2 pl-13">
          <p className="text-small text-text-muted">
            {t("notifications:offer.until", {
              time: formatDateTime(item.offer.expires_at, locale),
            })}
          </p>
          <AcceptOfferButton
            activityId={item.activity.id}
            rsvpId={item.offer.rsvp_id}
            version={item.offer.version}
            onAccepted={() => setAccepted(true)}
          />
        </div>
      )}
      {isOffer && !accepted && !item.offer && (
        <p className="pl-13 text-small text-text-muted">{t("notifications:offer.ended")}</p>
      )}
    </li>
  );
}
