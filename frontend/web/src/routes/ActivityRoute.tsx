import { Link, useParams } from "react-router";
import { Button } from "../components/ui/button";
import { useActivity, useCategories, type Activity } from "../features/activities/api";
import { ActivityDetails } from "../features/activities/components/ActivityDetails";
import { useRegions } from "../features/onboarding/api";
import { useMyRsvpFor } from "../features/rsvp/api";
import { useAppTranslation } from "../lib/i18n";
import { Skeleton } from "../components/ui/skeleton";

function ActivityContent({ activity }: { activity: Activity }) {
  const { t } = useAppTranslation();
  const categories = useCategories();
  const regions = useRegions();
  const place = useMyRsvpFor(activity.id);
  return (
    <ActivityDetails
      activity={activity}
      category={categories.data?.find(({ id }) => id === activity.category_id)}
      area={regions.data?.find(({ id }) => id === activity.venue.area_id)?.name}
      place={place.data}
      pinHost
      placeError={
        place.isError ? (
          <div className="flex flex-col items-start gap-3 rounded-2xl border border-border bg-surface p-4">
            <p role="alert">{t("activity:placeFailed")}</p>
            <Button variant="outline" onClick={() => void place.refetch()}>
              {t("common:retry")}
            </Button>
          </div>
        ) : null
      }
    />
  );
}

export function ActivityRoute() {
  const { slug = "" } = useParams();
  const { t } = useAppTranslation();
  const activity = useActivity(slug);
  if (activity.isPending) {
    return (
      <div role="status" className="space-y-4">
        <span className="sr-only">{t("common:loading")}</span>
        <Skeleton className="h-64 rounded-2xl" />
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((n) => (
            <Skeleton key={n} className="h-20 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-48 rounded-2xl" />
      </div>
    );
  }
  if (activity.isError) {
    return (
      <div className="flex flex-col items-start gap-4">
        <h1 role="alert" className="font-display text-2xl font-semibold">
          {t("activity:loadFailed")}
        </h1>
        <Button variant="outline" onClick={() => void activity.refetch()}>
          {t("common:retry")}
        </Button>
      </div>
    );
  }
  if (!activity.data) {
    return (
      <div className="flex flex-col items-start gap-4">
        <h1 className="font-display text-2xl font-semibold">{t("activity:notFound")}</h1>
        <Button asChild variant="outline">
          <Link to="/">{t("activity:back")}</Link>
        </Button>
      </div>
    );
  }
  return <ActivityContent activity={activity.data} />;
}
