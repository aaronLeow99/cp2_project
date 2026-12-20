import { matchLocale } from "@gatherx/i18n/metadata";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../components/ui/button";
import { notify } from "../../../components/ui/toast";
import type { Schemas } from "../../../lib/api";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { formatDateTime } from "../../../lib/time";
import { phase } from "../../activities/activity-facts";
import type { Viewer } from "../../activities/hooks/useViewerRole";
import type { JoinAttribution } from "../api";
import { useRsvpAction } from "../hooks/useRsvpAction";

type Activity = Schemas["ActivityView"];

/**
 * What `/a/:slug?offer=1` shows (T-W5.01, ADR 0022). The link in the offer email is a plain page
 * address with no token: the person signs in first (RequireAuth keeps the query), and opening the
 * page does nothing.
 * - The account that holds the open offer sees a card with the deadline and a button; only the
 *   button accepts, through the same endpoint as the activity bar.
 * - Any other case gets one notice that says the same thing whoever the person is. It does not
 *   say whether the account has an offer, a place, or nothing, so a forwarded link tells a
 *   stranger nothing.
 */
export function OfferLinkNotice({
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
  const { mutation } = useRsvpAction(activity, viewer.rsvp, attribution);
  // The page refetches after a successful accept and the offer is gone; keep saying it worked.
  const [accepted, setAccepted] = useState(false);

  const when = phase(activity, now);
  const open =
    viewer.role.kind === "offered" &&
    viewer.actions.includes("accept_offer") &&
    when !== "cancelled" &&
    when !== "ended";

  if (accepted) {
    return (
      <p
        role="status"
        className="mx-auto mb-4 max-w-5xl rounded-xl border border-border bg-surface px-4 py-3 text-sm"
      >
        {t("activity:bar.done.accepted")}
      </p>
    );
  }

  if (!open || viewer.role.kind !== "offered") {
    return (
      <section
        aria-labelledby="offer-link-generic"
        className="mx-auto mb-4 flex max-w-5xl flex-col gap-1 rounded-xl border border-border bg-surface px-4 py-3"
      >
        <h2 id="offer-link-generic" className="text-sm font-semibold">
          {t("activity:offerLink.genericTitle")}
        </h2>
        <p className="text-sm text-text-muted">{t("activity:offerLink.genericBody")}</p>
      </section>
    );
  }

  const busy = mutation.isPending;
  const until = viewer.role.until;
  function accept() {
    if (mutation.isPending) return;
    mutation.mutate("accept", {
      onSuccess: () => {
        setAccepted(true);
        notify("success", t("activity:bar.done.accepted"));
      },
      onError: (cause) => notify("error", t(errorKey(cause, "errors:rsvp.failed"))),
    });
  }

  return (
    <section
      aria-labelledby="offer-link-title"
      className="mx-auto mb-4 flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-xl border border-border bg-surface-muted px-5 py-4"
    >
      <div className="flex min-w-0 flex-auto flex-col gap-0.5">
        <h2 id="offer-link-title" className="font-semibold break-words text-text">
          {t("activity:offerLink.title")}
        </h2>
        {until && (
          <p className="text-sm break-words text-text-muted">
            {t("activity:offerLink.body", { time: formatDateTime(until, locale) })}
          </p>
        )}
      </div>
      <Button aria-busy={busy} aria-disabled={busy || undefined} onClick={accept}>
        {busy ? (
          <>
            <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
            {t("activity:bar.joining")}
          </>
        ) : (
          <>
            {t("activity:bar.accept")}
            <ArrowRight aria-hidden="true" />
          </>
        )}
      </Button>
    </section>
  );
}
