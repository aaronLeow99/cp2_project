import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import { Button } from "../components/ui/button";
import { useActivity, useCategories } from "../features/activities/api";
import {
  ActivityDetails,
  ActivityDetailsSkeleton,
} from "../features/activities/components/ActivityDetails";
import { useViewerRole } from "../features/activities/hooks/useViewerRole";
import { useSession } from "../features/auth/api";
import { useInvitePreview } from "../features/invites/api";
import { clearInvites, currentInvite, rememberRedeemed } from "../features/invites/storage";
import { errorKey } from "../lib/errors";
import { useRegions } from "../features/onboarding/api";
import { attributionFrom } from "../features/rsvp/attribution";
import { RsvpPanel } from "../features/rsvp/components/RsvpPanel";
import { useAppTranslation } from "../lib/i18n";

/**
 * `/a/:slug` (T-W2.06): reads the slug and composes the activity page and its states. The
 * history state says where the page was opened from, for join attribution (T-W3.02).
 */
export function ActivityRoute() {
  const { slug = "" } = useParams();
  const account = useSession().data?.id;
  return <ActivityContent key={JSON.stringify([slug, account])} slug={slug} account={account} />;
}

function ActivityContent({ slug, account }: { slug: string; account?: string }) {
  const { t } = useAppTranslation();
  const { state } = useLocation();
  const [entry, setEntry] = useState(() => currentInvite(slug, account));
  const invite = useInvitePreview(account, entry);
  const detail = useActivity(slug, !entry);
  const activity = entry ? invite : detail;
  const categories = useCategories();
  const regions = useRegions();
  const viewer = useViewerRole(activity.data ?? undefined);
  useEffect(() => {
    if (!entry) return;
    if (invite.data && account) rememberRedeemed(entry, account);
    const timer = window.setTimeout(
      () => setEntry(undefined),
      Math.max(0, entry.deadline - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [account, entry, invite.data]);
  const finishInvite = () => {
    clearInvites();
    setEntry(undefined);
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
  return (
    <>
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
        footer={
          viewer && (
            <RsvpPanel
              activity={data}
              viewer={viewer}
              now={now}
              attribution={attributionFrom(state)}
              inviteToken={entry?.token}
              onInviteJoined={entry ? finishInvite : undefined}
            />
          )
        }
      />
    </>
  );
}
