import { matchLocale, type Locale } from "@gatherx/i18n/metadata";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CalendarDays, PencilLine } from "lucide-react";
import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router";
import { AppShell } from "../app/layouts/AppShell";
import { TranslationGate } from "../components/common/TranslationGate";
import { SkeletonRows, Waiting } from "../components/common/Waiting";
import { Avatar } from "../components/ui/avatar";
import { Button } from "../components/ui/button";
import { Dialog, DialogTrigger } from "../components/ui/dialog";
import { Skeleton } from "../components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import { useSession } from "../features/auth/api";
import {
  useProfileGroups,
  useProfileHeader,
  useProfileHistory,
  useProfileStats,
  type ProfileView,
} from "../features/profile/api";
import { ProfileCharts, ProfileChartsLoading } from "../features/profile/components/ProfileCharts";
import { ProfileGroups, ProfileHistory } from "../features/profile/components/ProfileLists";
import { profileKeys } from "../features/profile/keys";
import { BRAND_NAME } from "../lib/brand";
import { hanLang } from "../lib/han";
import { useAppTranslation } from "../lib/i18n";
import { formatDate } from "../lib/time";

const loadProfileEditor = () => import("../features/profile/components/EditProfileDialog");
const EditProfileDialog = lazy(loadProfileEditor);
const editorTranslations = ["settings"] as const;

function ProfileLoading() {
  return (
    <Waiting>
      <SkeletonRows className="h-24 rounded-lg" />
    </Waiting>
  );
}

/**
 * Beside the button that opens the editor, while its code and text download. The editor is a part
 * of the page, so "Try again" asks for the code again and never loads the whole page.
 */
function EditorLoading() {
  return (
    <Waiting onRetry={() => void loadProfileEditor().catch(() => undefined)}>
      <Skeleton className="h-10 w-40 rounded-full" />
    </Waiting>
  );
}

function ProfileError({ retry }: { retry: () => void }) {
  const { t } = useAppTranslation();
  return (
    <div className="flex flex-col items-start gap-3 rounded-lg border border-border bg-surface p-6">
      <p role="alert" className="text-text-muted">
        {t("profile:loadFailed")}
      </p>
      <Button variant="outline" onClick={retry}>
        {t("common:retry")}
      </Button>
    </div>
  );
}

function ProfileNotFound() {
  const { t } = useAppTranslation();
  return (
    <section className="flex min-h-64 flex-col items-start justify-center gap-4 rounded-xl border border-border bg-surface p-7 sm:p-10">
      <h1 className="text-h1">{t("profile:notFound")}</h1>
      <Button asChild variant="outline">
        <Link to="/">
          <ArrowLeft aria-hidden="true" />
          {t("common:forbidden.home")}
        </Link>
      </Button>
    </section>
  );
}

function PublicProfileLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-bg text-text">
      <header className="mx-auto flex h-16 max-w-5xl items-center px-6">
        <Link
          to="/"
          className="rounded-xs text-h2 focus-visible:outline-2 focus-visible:outline-ring"
        >
          {BRAND_NAME}
        </Link>
      </header>
      <main className="mx-auto w-full max-w-5xl px-6 pb-12">{children}</main>
    </div>
  );
}

function ProfileHeader({
  view,
  account,
  locale,
  editing,
  onEdit,
}: {
  view: ProfileView;
  account?: string;
  locale: Locale;
  editing: boolean;
  onEdit: (open: boolean) => void;
}) {
  const { t } = useAppTranslation();
  return (
    <header className="min-w-0 overflow-hidden rounded-xl border border-border bg-surface">
      <div className="relative aspect-[3/1] max-h-64 w-full bg-linear-to-br from-surface-muted to-primary-soft">
        {view.banner_url && (
          <img src={view.banner_url} alt="" className="absolute inset-0 size-full object-cover" />
        )}
      </div>
      <div className="px-5 pb-6 md:px-7">
        <div className="relative mb-4 flex items-end justify-between gap-3">
          <div className="-mt-9 size-20 shrink-0 rounded-full bg-surface p-1 md:-mt-12 md:size-26">
            {view.avatar_url ? (
              <img src={view.avatar_url} alt="" className="size-full rounded-full object-cover" />
            ) : (
              <Avatar name={view.display_name} className="size-full text-h1" />
            )}
          </div>
          {account && (
            <Dialog open={editing} onOpenChange={onEdit}>
              <DialogTrigger asChild>
                <Button variant="outline">
                  <PencilLine aria-hidden="true" />
                  {t("profile:edit.title")}
                </Button>
              </DialogTrigger>
              {editing && (
                <TranslationGate
                  required={editorTranslations}
                  preload={loadProfileEditor}
                  fallback={<EditorLoading />}
                >
                  <Suspense fallback={<EditorLoading />}>
                    <EditProfileDialog view={view} account={account} />
                  </Suspense>
                </TranslationGate>
              )}
            </Dialog>
          )}
        </div>
        <h1 lang={hanLang(view.display_name)} className="line-clamp-2 text-h1">
          {view.display_name}
        </h1>
        <p className="mt-1 break-words text-text-muted">@{view.username}</p>
        {view.bio && <p className="mt-4 max-w-prose break-words whitespace-pre-wrap">{view.bio}</p>}
        <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-body text-text-muted">
          {view.location_name && <span>{view.location_name}</span>}
          <span className="flex items-center gap-2">
            <CalendarDays className="size-4" aria-hidden="true" />
            {t("profile:joined", { date: formatDate(view.member_since, locale) })}
          </span>
        </p>
      </div>
    </header>
  );
}

export function ProfileRoute() {
  const { username } = useParams();
  const canonical = (username ?? "").trim().toLowerCase();
  return <ProfileContent key={canonical} username={canonical} />;
}

function ProfileContent({ username }: { username: string }) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale(i18n.languages);
  const session = useSession(false).data;
  const account = session?.id;
  const client = useQueryClient();
  const profile = useProfileHeader(account, username);
  const view = profile.data;
  const own = view?.relation === "self";
  const owner = own && session?.username === username ? account : undefined;
  const [params, setParams] = useSearchParams();
  // There is no Stats tab: an old ?tab=stats link opens the default tab, with the charts above it.
  const tab = params.get("tab") === "history" || !own ? "history" : "groups";
  const edit = Boolean(owner && params.get("edit") === "1");
  // A username that was given up answers with the current one for 90 days (D-39).
  const moved = Boolean(view && view.username !== username);
  const authorized = Boolean(view && !moved && !profile.isError && !profile.isFetching);
  const groups = useProfileGroups(owner, username, authorized && tab === "groups");
  const history = useProfileHistory(account, username, authorized && tab === "history");
  const stats = useProfileStats(account, username, authorized);
  const historyDenied = history.data?.pages.includes(null) ?? false;
  const denied = view === null || historyDenied || stats.data === null;

  useEffect(() => {
    if (!denied) return;
    const keys = profileKeys(account, username);
    if (view !== null) client.setQueryData(keys.header, null);
    for (const queryKey of [keys.history, keys.stats, keys.groups]) {
      void client.cancelQueries({ queryKey, exact: true });
      client.removeQueries({ queryKey, exact: true });
    }
  }, [account, client, denied, username, view]);

  function changeParam(name: "tab" | "edit", value?: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next);
  }

  if (view && moved && !profile.isError) {
    const search = params.size ? `?${params}` : "";
    return <Navigate replace to={`/u/${encodeURIComponent(view.username)}${search}`} />;
  }

  let content: ReactNode;
  if (denied) content = <ProfileNotFound />;
  else if (profile.isError) content = <ProfileError retry={() => void profile.refetch()} />;
  else if (!view || (!authorized && !edit)) content = <ProfileLoading />;
  else {
    const panel = tab === "groups" ? groups : history;
    content = (
      <>
        <ProfileHeader
          view={view}
          account={owner}
          locale={locale}
          editing={edit}
          onEdit={(open) => changeParam("edit", open ? "1" : undefined)}
        />
        {stats.isError ? (
          <ProfileError retry={() => void stats.refetch()} />
        ) : stats.data ? (
          <ProfileCharts stats={stats.data} locale={locale} own={Boolean(owner)} />
        ) : (
          <ProfileChartsLoading />
        )}
        <Tabs value={tab} onValueChange={(value) => changeParam("tab", value)} className="min-w-0">
          <TabsList
            aria-label={t("profile:tabsLabel")}
            className="max-w-full overflow-x-auto rounded-full"
          >
            {own && (
              <TabsTrigger className="h-10 rounded-full" value="groups">
                {t("profile:groups")}
              </TabsTrigger>
            )}
            <TabsTrigger className="h-10 rounded-full" value="history">
              {t("profile:history")}
            </TabsTrigger>
          </TabsList>
          <TabsContent value={tab}>
            {panel.isError ? (
              <ProfileError retry={() => void panel.refetch()} />
            ) : panel.isPending ? (
              <ProfileLoading />
            ) : tab === "groups" ? (
              <ProfileGroups items={groups.data ?? []} locale={locale} />
            ) : (
              <ProfileHistory
                items={history.data?.pages.flatMap((page) => page?.items ?? []) ?? []}
                own={own}
                locale={locale}
                more={history.hasNextPage}
                loadingMore={history.isFetchingNextPage}
                loadMore={() => void history.fetchNextPage()}
              />
            )}
          </TabsContent>
        </Tabs>
      </>
    );
  }

  const signedIn = Boolean(account || (view && view.relation !== "anonymous"));
  const article = <div className="mx-auto grid w-full max-w-5xl min-w-0 gap-5">{content}</div>;
  return signedIn ? (
    <AppShell>{article}</AppShell>
  ) : (
    <PublicProfileLayout>{article}</PublicProfileLayout>
  );
}
