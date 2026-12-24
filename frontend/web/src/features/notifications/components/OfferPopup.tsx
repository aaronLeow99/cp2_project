import { matchLocale } from "@gatherx/i18n/metadata";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, matchPath, useLocation } from "react-router";
import { TranslationGate } from "../../../components/common/TranslationGate";
import { openPanel } from "../../../components/common/panel-link";
import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import { useAppTranslation } from "../../../lib/i18n";
import { formatDateTime } from "../../../lib/time";
import { useActivity } from "../../activities/api";
import { useSession } from "../../auth/api";
import { useUpcomingRsvps, type MyRsvp } from "../../rsvp/api";
import { privateKey } from "../../auth/session-cache";
import { AcceptOfferButton } from "./NotificationRow";

const CLOSED = "gatherx.offer-popup.closed";
const offerTranslations = ["notifications"] as const;

/** An offer is told apart by its RSVP and version: a new offer, even for the same activity, is new. */
const offerKey = (rsvp: MyRsvp) => `${rsvp.id}:${rsvp.version}`;

/** What this browser tab has closed. It lives in sessionStorage only: the server is not told. */
function readClosed(): Set<string> {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(CLOSED) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((v) => typeof v === "string") : []);
  } catch {
    return new Set();
  }
}

function writeClosed(closed: Set<string>) {
  try {
    sessionStorage.setItem(CLOSED, JSON.stringify([...closed]));
  } catch {
    // Storage is blocked: the pop-up may show again on the next page, which is acceptable.
  }
}

/**
 * The pop-up for an open waitlist offer (T-W5.02). The shell mounts it only after the first screen
 * has rendered, so the request for the account's upcoming RSVPs never delays that screen. It shows
 * while an offer is open to the account (status offered, not past its deadline), for as long as
 * this tab has not closed it. The page for that activity already offers a way to accept. It
 * reads again when a notification arrives, on a reconnect and on focus, so a new offer shows up
 * without a reload.
 */
export function OfferPopup() {
  const client = useQueryClient();
  const account = useSession().data?.id;
  const location = useLocation();
  const rsvps = useUpcomingRsvps(100);
  const [closed, setClosed] = useState(readClosed);

  useEffect(() => {
    if (!account) return;
    let stop: (() => void) | undefined;
    let disposed = false;
    void import("../../realtime/socket").then(({ subscribeRealtime }) => {
      if (disposed) return;
      stop = subscribeRealtime(client, account, (event) => {
        if (event.type === "notification.created" || event.type === "resumed") {
          void client.invalidateQueries({ queryKey: privateKey(account, "rsvps") });
        }
      });
    });
    return () => {
      disposed = true;
      stop?.();
    };
  }, [account, client]);

  const now = new Date();
  const liveOffers = (rsvps.data ?? []).filter(
    (rsvp) =>
      rsvp.status === "offered" &&
      rsvp.offer_expires_at !== null &&
      Date.parse(rsvp.offer_expires_at) > now.getTime() &&
      !closed.has(offerKey(rsvp)),
  );
  const activityReference = matchPath("/a/:slug", location.pathname)?.params.slug;
  const activity = useActivity(
    activityReference ?? "",
    liveOffers.length > 0 && Boolean(activityReference),
  );
  const currentActivityId = activity.data?.id ?? activityReference;
  // Wait for the slug lookup before deciding which offers belong on this page. The detail
  // shares this query, so the popup cannot flash over the RSVP bar during the initial load.
  const resolving = Boolean(activityReference) && activity.isPending;
  // One dialog at a time: the offer waits until the activity panel is closed.
  const offers =
    resolving || openPanel(location)
      ? []
      : liveOffers.filter((rsvp) => rsvp.activity_id !== currentActivityId);

  function close() {
    const next = new Set(closed);
    for (const rsvp of offers) next.add(offerKey(rsvp));
    writeClosed(next);
    setClosed(next);
  }

  if (offers.length === 0) return null;
  return (
    <TranslationGate required={offerTranslations} fallback={null}>
      <OfferDialog offers={offers} close={close} />
    </TranslationGate>
  );
}

function OfferDialog({ offers, close }: { offers: MyRsvp[]; close: () => void }) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  return (
    <Dialog
      open={offers.length > 0}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent closeLabel={t("common:close")}>
        <DialogHeader>
          <DialogTitle>
            {offers.length > 1
              ? t("notifications:popup.titleMany")
              : t("notifications:popup.title")}
          </DialogTitle>
          <DialogDescription>{t("notifications:popup.body")}</DialogDescription>
        </DialogHeader>
        <ul className="flex max-h-[50dvh] flex-col gap-3 overflow-y-auto">
          {offers.map((rsvp) => (
            <li
              key={offerKey(rsvp)}
              className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
            >
              <p className="font-semibold break-words">{rsvp.activity_title}</p>
              <p className="text-body text-text-muted">
                {t("notifications:when", { time: formatDateTime(rsvp.activity_starts_at, locale) })}
              </p>
              {rsvp.offer_expires_at && (
                <p className="text-body text-text-muted">
                  {t("notifications:offer.until", {
                    time: formatDateTime(rsvp.offer_expires_at, locale),
                  })}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <AcceptOfferButton
                  activityId={rsvp.activity_id}
                  rsvpId={rsvp.id}
                  version={rsvp.version}
                />
                <Button asChild variant="outline" size="sm">
                  <Link to={`/a/${rsvp.activity_id}`} onClick={close}>
                    {t("notifications:offer.view")}
                  </Link>
                </Button>
              </div>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="ghost" onClick={close}>
            {t("notifications:popup.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
