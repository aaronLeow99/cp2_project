import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { SkeletonRows, Waiting } from "../components/common/Waiting";
import { Button } from "../components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import { useActivity, type Activity } from "../features/activities/api";
import { useActivityRealtime } from "../features/activities/hooks/useActivityRealtime";
import { useSession } from "../features/auth/api";
import { GearListPanel } from "../features/gear/components/GearListPanel";
import { InviteManager } from "../features/invites/InviteManager";
import { ActivityEditor } from "../features/manage/components/ActivityEditor";
import { Attendance } from "../features/manage/components/Attendance";
import { CancelActivity, Roster } from "../features/manage/components/HostActions";
import { ShortfallNotice } from "../features/manage/components/ShortfallNotice";
import type { TeamsWork } from "../features/teams/arrangement";
import { TeamsPanel } from "../features/teams/components/TeamsPanel";
import { hanLang } from "../lib/han";
import { useAppTranslation } from "../lib/i18n";

export function ManageActivityRoute() {
  const { t } = useAppTranslation();
  const { slug = "" } = useParams();
  const account = useSession().data?.id;
  const activity = useActivity(slug);
  useActivityRealtime(
    account,
    slug,
    activity.data?.id,
    activity.data?.status === "published" && !!activity.data.viewer?.actions.includes("manage"),
  );
  if (activity.isPending)
    return (
      <Waiting>
        <SkeletonRows className="h-24 rounded-lg" />
      </Waiting>
    );
  // An update that fails leaves the page, and what the host is typing, as it is.
  if (activity.isError && !activity.data)
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="alert">{t("activity:manage.failed")}</p>
        <Button variant="outline" onClick={() => void activity.refetch()}>
          {t("common:retry")}
        </Button>
      </div>
    );
  if (!activity.data) return <h1 className="text-h1">{t("activity:notFound.title")}</h1>;
  if (!account || !activity.data.viewer?.actions.includes("manage"))
    return <h1 className="text-h1">{t("common:forbidden.title")}</h1>;
  return <ManagePage key={account + activity.data.id} account={account} activity={activity.data} />;
}

function ManagePage({ activity, account }: { activity: Activity; account: string }) {
  const { t } = useAppTranslation();
  const [now, setNow] = useState(() => Date.now());
  const start = Date.parse(activity.starts_at);
  const deadline = Date.parse(activity.ends_at) + 86_400_000;
  useEffect(() => {
    const next = [start, deadline].find((time) => time > now);
    if (!next) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(next - now, 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [start, deadline, now]);
  const published = activity.status === "published";
  const started = published && now >= start;
  const canEdit = activity.status === "draft" || (published && !started);
  const canCancel = canEdit || (published && now < deadline);
  const hasTeams = !!activity.teams_enabled && (published || activity.status === "completed");
  // The reminders to confirm who came link to `?tab=attendance`, the activity page to `?tab=teams`.
  const asked = useSearchParams()[0].get("tab");
  const usual = started ? "attendance" : canEdit ? "edit" : "roster";
  const [tab, setTab] = useState(asked === "attendance" || asked === "teams" ? asked : usual);
  const gone = (tab === "edit" && !canEdit) || (tab === "teams" && !hasTeams);
  const visibleTab = !gone ? tab : tab === "edit" ? "attendance" : usual;
  // Teams that are not confirmed yet stay while the host looks at another tab.
  const [teams, setTeams] = useState<TeamsWork>({});
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost">
          <Link to="/hosted">{t("activity:manage.hosted")}</Link>
        </Button>
        <Button asChild variant="ghost">
          <Link to={"/a/" + activity.public_slug}>{t("activity:manage.viewActivity")}</Link>
        </Button>
      </div>
      <header className="rounded-xl border border-border bg-surface p-5">
        <p className="text-body text-text-muted">{t("activity:manage.action")}</p>
        <h1 lang={hanLang(activity.title)} className="line-clamp-2 text-h1">
          {activity.title}
        </h1>
      </header>
      {activity.status === "cancelled" && (
        <p className="rounded-lg border border-border bg-surface p-4">
          {activity.cancellation_reason ?? t("activity:bar.cancelledLine")}
        </p>
      )}
      <ShortfallNotice account={account} activity={activity} />
      <Tabs value={visibleTab} onValueChange={setTab}>
        <TabsList className="mb-4 w-fit max-w-full overflow-x-auto *:shrink-0">
          {canEdit && <TabsTrigger value="edit">{t("activity:manage.edit")}</TabsTrigger>}
          <TabsTrigger value="roster">{t("activity:manage.roster")}</TabsTrigger>
          {hasTeams && <TabsTrigger value="teams">{t("activity:teams.title")}</TabsTrigger>}
          <TabsTrigger value="attendance">{t("activity:manage.attendanceTab")}</TabsTrigger>
          <TabsTrigger value="gear">{t("activity:gear.title")}</TabsTrigger>
          <TabsTrigger value="invites">{t("activity:invites.tab")}</TabsTrigger>
        </TabsList>
        {canEdit && (
          <TabsContent value="edit">
            <ActivityEditor activity={activity} account={account} />
          </TabsContent>
        )}
        <TabsContent value="roster">
          <Roster activity={activity} account={account} canRemove={published && !started} />
        </TabsContent>
        {hasTeams && (
          <TabsContent value="teams">
            <TeamsPanel account={account} activity={activity} work={teams} onWork={setTeams} />
          </TabsContent>
        )}
        <TabsContent value="attendance">
          <Attendance activity={activity} account={account} />
        </TabsContent>
        <TabsContent value="gear">
          <GearListPanel account={account} activity={activity} manage />
        </TabsContent>
        <TabsContent value="invites">
          <InviteManager
            activity={activity}
            account={account}
            beforeStart={published && !started}
          />
        </TabsContent>
      </Tabs>
      {/* Last on the page, under every tab: it cannot be undone. */}
      {canCancel && (
        <div className="border-t border-border pt-5">
          <CancelActivity account={account} activity={activity} afterStart={started} />
        </div>
      )}
    </div>
  );
}
