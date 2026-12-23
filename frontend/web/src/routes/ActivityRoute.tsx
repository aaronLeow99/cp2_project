import { useEffect, useReducer, useRef, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router";
import { RequireAuth, RequireOnboarded } from "../app/guards";
import { AppShell } from "../app/layouts/AppShell";
import { Button } from "../components/ui/button";
import { useActivity, useCategories } from "../features/activities/api";
import {
  ActivityDetails,
  ActivityDetailsSkeleton,
} from "../features/activities/components/ActivityDetails";
import { useActivityRealtime } from "../features/activities/hooks/useActivityRealtime";
import { useViewerRole } from "../features/activities/hooks/useViewerRole";
import { useSession } from "../features/auth/api";
import { GearListPanel } from "../features/gear/components/GearListPanel";
import { useInvitePreview } from "../features/invites/api";
import { clearInvite, currentInvite, rememberRedeemed } from "../features/invites/storage";
import { errorKey } from "../lib/errors";
import { useRegions } from "../features/onboarding/api";
import type { JoinAttribution } from "../features/rsvp/api";
import { attributionFrom } from "../features/rsvp/attribution";
import { ActivityReminders } from "../features/rsvp/components/ActivityReminders";
import { OfferLinkNotice } from "../features/rsvp/components/OfferLinkNotice";
import { RsvpPanel } from "../features/rsvp/components/RsvpPanel";
import { ShareDialog } from "../features/share/components/ShareDialog";
import { SharePreviewPage } from "../features/share/components/SharePreviewPage";
import { useAppTranslation } from "../lib/i18n";

/**
 * `/a/:slug` (T-W2.06): reads the slug and composes the activity page and its states. The
 * history state says where the page was opened from, for join attribution (T-W3.02).
 */
export function ActivityEntryRoute() {
  const [search] = useSearchParams();
  const { slug = "" } = useParams();
  if (search.get("preview") === "share") return <SharePreviewPage slug={slug} />;
  return (
    <RequireAuth>
      <RequireOnboarded>
        <AppShell>
          <ActivityRoute />
        </AppShell>
      </RequireOnboarded>
    </RequireAuth>
  );
}

export function ActivityRoute() {
  const { slug = "" } = useParams();
  const account = useSession().data?.id;
  return <ActivityContent key={JSON.stringify([slug, account])} slug={slug} account={account} />;
}

function ActivityContent({ slug, account }: { slug: string; account?: string }) {
  const { t } = useAppTranslation();
  const { state } = useLocation();
  const [search] = useSearchParams();
  const [entry, setEntry] = useState(() => currentInvite(slug, account));
  const invite = useInvitePreview(account, entry);
  const detail = useActivity(slug, !entry);
  const activity = entry ? invite : detail;
  const categories = useCategories();
  const regions = useRegions();
  const viewer = useViewerRole(activity.data ?? undefined);
  const startsAt = activity.data?.starts_at;
  const endsAt = activity.data?.ends_at;
  const [, refreshPhase] = useReducer((tick: number) => tick + 1, 0);
  useEffect(() => {
    if (!startsAt || !endsAt) return;
    const boundaries = [Date.parse(startsAt), Date.parse(endsAt)];
    let timer: number | undefined;
    function scheduleBoundary() {
      const now = Date.now();
      const next = boundaries.find((value) => value > now);
      if (next === undefined) return;
      // A distant activity may be beyond the browser's maximum timer delay.
      timer = window.setTimeout(
        () => {
          refreshPhase();
          scheduleBoundary();
        },
        Math.min(next - now, 2_147_483_647),
      );
    }
    scheduleBoundary();
    return () => window.clearTimeout(timer);
  }, [startsAt, endsAt]);
  useActivityRealtime(
    account,
    slug,
    activity.data?.id,
    activity.data?.status === "published" &&
      !!viewer &&
      ["host", "member", "offered"].includes(viewer.role.kind),
  );
  useEffect(() => {
    if (!entry) return;
    if (invite.data && account) rememberRedeemed(entry, account);
    const timer = window.setTimeout(
      () => setEntry(undefined),
      Math.max(0, entry.deadline - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [account, entry, invite.data]);
  // A join can answer after the viewer has opened another activity (or account): this page is gone.
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  /** Ends this page's invitation only; false when the page is no longer open. */
  const finishInvite = () => {
    if (entry) clearInvite(entry);
    setEntry(undefined);
    return shown.current;
  };

  if (activity.isPending) {
    return (
      <>
        <p role="status" className="sr-only">
          {t("common:loading")}
        </p>
        <ActivityDetailsSkeleton />
      </>
    );
  }
  if (activity.isError) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="alert">{t(errorKey(activity.error, "errors:activity.loadFailed"))}</p>
        <Button variant="outline" onClick={() => void activity.refetch()}>
          {t("common:retry")}
        </Button>
      </div>
    );
  }
  if (!activity.data) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-start gap-3">
        <h1 className="font-display text-2xl font-bold tracking-tight">
          {t("activity:notFound.title")}
        </h1>
        <p className="text-text-muted">{t("activity:notFound.body")}</p>
        <Button asChild variant="outline">
          <Link to="/">{t("activity:notFound.home")}</Link>
        </Button>
      </div>
    );
  }

  const data = activity.data;
  const category = categories.data?.find((item) => item.id === data.category_id);
  const area = regions.data?.find((region) => region.id === data.venue.area_id);
  const areaState = regions.data?.find((region) => region.id === area?.parent_id);
  const areaLabel = area ? (areaState ? `${areaState.name} · ${area.name}` : area.name) : null;
  const now = new Date();
  const attribution: JoinAttribution =
    entry || search.get("from") === "share" ? { source: "share_link" } : attributionFrom(state);
  return (
    <>
      {search.get("offer") === "1" && viewer && (
        <OfferLinkNotice activity={data} viewer={viewer} now={now} attribution={attribution} />
      )}
      {entry && (
        <p className="mx-auto mb-4 max-w-5xl rounded-xl border border-border bg-surface px-4 py-3 text-sm">
          {t("activity:invites.preview")}
        </p>
      )}
      <ActivityDetails
        activity={data}
        category={category}
        area={areaLabel}
        now={now}
        joined={viewer?.role.kind === "host" || viewer?.role.kind === "member"}
        titleAction={
          data.status === "published" &&
          data.visibility !== "invite_only" &&
          now.getTime() < Date.parse(data.ends_at) && (
            <ShareDialog slug={data.public_slug} title={data.title} />
          )
        }
        memberContent={
          account &&
          viewer &&
          ["host", "member", "offered"].includes(viewer.role.kind) && (
            <div className="flex flex-col gap-4">
              {viewer.rsvp?.status === "confirmed" &&
                data.status === "published" &&
                now.getTime() < Date.parse(data.starts_at) && (
                  <ActivityReminders activityId={data.id} rsvpId={viewer.rsvp.id} />
                )}
              <GearListPanel
                account={account}
                activity={data}
                offerUntil={viewer.role.kind === "offered" ? viewer.role.until : undefined}
              />
            </div>
          )
        }
        footer={
          viewer && (
            <RsvpPanel
              activity={data}
              viewer={viewer}
              now={now}
              attribution={attribution}
              inviteToken={entry?.token}
              onInviteJoined={entry ? finishInvite : undefined}
              offerCardShown={search.get("offer") === "1"}
              asksLevel={data.asks_level}
            />
          )
        }
      />
    </>
  );
}
