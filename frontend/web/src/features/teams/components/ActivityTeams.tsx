import { useId } from "react";
import { Link } from "react-router";
import { SkeletonRows, Waiting } from "../../../components/common/Waiting";
import { Button } from "../../../components/ui/button";
import { useAppTranslation } from "../../../lib/i18n";
import type { Activity } from "../../activities/api";
import { phase } from "../../activities/activity-facts";
import type { Viewer } from "../../activities/hooks/useViewerRole";
import { teamsError, useTeams } from "../api";
import { TeamCards } from "./TeamCards";

/**
 * The teams on the activity page, for the host, members and people with an open offer. They see
 * them only after the host has confirmed them (ADR 0030), and never a level (INV-29).
 */
export function ActivityTeams({
  account,
  activity,
  viewer,
  now,
}: {
  account: string;
  activity: Activity;
  viewer: Viewer;
  now: Date;
}) {
  const { t } = useAppTranslation();
  const heading = useId();
  const when = phase(activity, now);
  const shown = !!activity.teams_enabled && activity.status !== "draft" && when !== "cancelled";
  const { data, isPending, error, refetch } = useTeams(account, activity.id, shown);
  if (!shown || data === null || (data && !data.teams && when === "ended")) return null;
  const host = viewer.role.kind === "host";
  const withoutTeam = data?.teams ? (data.without_team?.length ?? 0) : 0;
  return (
    <section
      aria-labelledby={heading}
      className="flex w-full flex-col gap-4 rounded-xl border border-border bg-surface p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={heading} className="text-h2">
          {t("activity:teams.title")}
        </h2>
        {viewer.actions.includes("manage") && (
          <Button asChild variant="outline">
            <Link to={`/a/${activity.public_slug}/manage?tab=teams`}>
              {t("activity:teams.manage")}
            </Link>
          </Button>
        )}
      </div>
      {isPending ? (
        <Waiting>
          <SkeletonRows />
        </Waiting>
      ) : !data ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert">{t(teamsError(error))}</p>
          <Button variant="outline" onClick={() => void refetch()}>
            {t("common:retry")}
          </Button>
        </div>
      ) : data.teams ? (
        <>
          {withoutTeam > 0 && (
            <p className="text-body">{t("activity:teams.without", { people: withoutTeam })}</p>
          )}
          <TeamCards
            teams={data.teams}
            places={data.places}
            isMe={(person) => person.rsvp_id === viewer.rsvp?.id || (host && person.is_organiser)}
          />
        </>
      ) : (
        <p className="text-body text-text-muted">
          {t(host ? "activity:teams.waitingHost" : "activity:teams.waiting")}
        </p>
      )}
    </section>
  );
}
