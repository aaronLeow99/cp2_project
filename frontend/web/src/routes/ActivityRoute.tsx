import { Link, useParams } from "react-router";
import { Button } from "../components/ui/button";
import { useActivity, useCategories } from "../features/activities/api";
import {
  ActivityDetails,
  ActivityDetailsSkeleton,
} from "../features/activities/components/ActivityDetails";
import { useViewerRole } from "../features/activities/hooks/useViewerRole";
import { useRegions } from "../features/onboarding/api";
import { useAppTranslation } from "../lib/i18n";

/** `/a/:slug` (T-W2.06): reads the slug and composes the activity page and its states. */
export function ActivityRoute() {
  const { t } = useAppTranslation();
  const { slug = "" } = useParams();
  const activity = useActivity(slug);
  const categories = useCategories();
  const regions = useRegions();
  const role = useViewerRole(activity.data ?? undefined);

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
  const state = regions.data?.find((region) => region.id === area?.parent_id);
  const areaLabel = area ? (state ? `${state.name} · ${area.name}` : area.name) : null;
  return (
    <ActivityDetails
      activity={data}
      category={category}
      area={areaLabel}
      role={role}
      now={new Date()}
    />
  );
}
