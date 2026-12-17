import { Link, useLocation, useParams } from "react-router";
import { Button } from "../components/ui/button";
import { useActivity, useCategories } from "../features/activities/api";
import {
  ActivityDetails,
  ActivityDetailsSkeleton,
} from "../features/activities/components/ActivityDetails";
import { useViewerRole } from "../features/activities/hooks/useViewerRole";
import { useRegions } from "../features/onboarding/api";
import { attributionFrom } from "../features/rsvp/attribution";
import { RsvpPanel } from "../features/rsvp/components/RsvpPanel";
import { useAppTranslation } from "../lib/i18n";

/**
 * `/a/:slug` (T-W2.06): reads the slug and composes the activity page and its states. The
 * history state says where the page was opened from, for join attribution (T-W3.02).
 */
export function ActivityRoute() {
  const { t } = useAppTranslation();
  const { slug = "" } = useParams();
  const { state } = useLocation();
  const activity = useActivity(slug);
  const categories = useCategories();
  const regions = useRegions();
  const viewer = useViewerRole(activity.data ?? undefined);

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
        <p role="alert">{t("errors:activity.loadFailed")}</p>
        <Button variant="outline" onClick={() => void activity.refetch()}>
          {t("common:retry")}
        </Button>
      </div>
    );
  }
  if (activity.data === null) {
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
          />
        )
      }
    />
  );
}
