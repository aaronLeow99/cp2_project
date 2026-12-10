import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { restoreSession, signOut, type Profile } from "../../auth/api";
import { ActivityAttendance } from "./ActivityAttendance";
import { ActivityEditor } from "./ActivityEditor";
import { ActivityRoster } from "./ActivityRoster";
import { activityKeys, listActivities, useCategories, type Activity, type Venue } from "../api";
import "./organiser.css";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

/** Organiser console; uses the app-wide QueryClient from src/app/providers.tsx. */
export function OrganiserPage() {
  const client = useQueryClient();
  const session = useQuery({
    queryKey: activityKeys.profile,
    queryFn: restoreSession,
    staleTime: 60_000,
  });
  const logout = useMutation({
    mutationFn: signOut,
    onSuccess: () => {
      client.setQueryData(activityKeys.profile, null);
      client.removeQueries({ queryKey: activityKeys.allActivities });
      client.removeQueries({ queryKey: activityKeys.allRosters });
      client.removeQueries({ queryKey: activityKeys.allAttendance });
    },
  });
  const profile = session.data;
  return (
    <div className="organiser-shell">
      <header className="organiser-top">
        <div className="organiser-top-inner">
          <a className="wordmark" href="/" aria-label="GatherX account">
            <span className="brand-mark" aria-hidden="true">
              G
            </span>{" "}
            GatherX
          </a>
          <nav aria-label="Account" className="organiser-nav">
            <a className="status-link" href="/status">
              System status
            </a>
            {profile && (
              <button
                className="organiser-button secondary-button"
                disabled={logout.isPending}
                onClick={() => logout.mutate()}
              >
                Sign out
              </button>
            )}
          </nav>
        </div>
      </header>
      <main className="organiser-content">
        {logout.error && (
          <p className="organiser-alert" role="alert">
            {logout.error.message}
          </p>
        )}
        {session.isPending ? (
          <p role="status">Checking your session…</p>
        ) : session.isError ? (
          <section className="organiser-panel organiser-gate">
            <h1>Could not load your account</h1>
            <button
              type="button"
              className="organiser-button secondary-button"
              onClick={() => void session.refetch()}
            >
              Retry
            </button>
          </section>
        ) : !profile ? (
          <section className="organiser-panel organiser-gate">
            <h1>Sign in to manage activities</h1>
            <a className="organiser-button main-button" href="/">
              Sign in
            </a>
          </section>
        ) : !profile.roles.includes("organiser") ? (
          <section className="organiser-panel organiser-gate">
            <h1>Organiser access required</h1>
            <p>Sign in with an organiser account to create and manage activities.</p>
            <a className="status-link" href="/">
              Back to your account
            </a>
          </section>
        ) : (
          <Workspace key={profile.id} profile={profile} />
        )}
      </main>
    </div>
  );
}

function Workspace({ profile }: { profile: Profile }) {
  const cache = useQueryClient();
  const key = activityKeys.activities(profile.id);
  const [editor, setEditor] = useState<Activity | null | undefined>();
  const [notice, setNotice] = useState("");
  const categories = useCategories().data ?? [];
  const activities = useInfiniteQuery({
    queryKey: key,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => listActivities(pageParam, signal),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
  const items = activities.data?.pages.flatMap((page) => page.items) ?? [];
  const uniqueVenues = new Map<string, Venue>();
  for (const item of items) uniqueVenues.set(item.venue.id, item.venue);
  if (editor) uniqueVenues.set(editor.venue.id, editor.venue);

  function showEditor(activity: Activity | null | undefined) {
    setNotice("");
    setEditor(activity);
  }

  return (
    <>
      <div className="organiser-heading">
        <div>
          <h1>Your activities</h1>
          <p className="organiser-hint">{profile.display_name}</p>
        </div>
        <button
          type="button"
          className="organiser-button main-button"
          onClick={() => showEditor(null)}
        >
          New activity
        </button>
      </div>
      {notice && (
        <p className="organiser-notice" role="status">
          {notice}
        </p>
      )}
      <div className={`organiser-layout${editor !== undefined ? " has-editor" : ""}`}>
        <section className="organiser-panel activity-list" aria-labelledby="activities-list">
          <div className="organiser-section-heading">
            <h2 id="activities-list">Activity list</h2>
          </div>
          {activities.isPending && <p role="status">Loading activities…</p>}
          {activities.isError && (
            <div className="organiser-alert" role="alert">
              <p>{activities.error.message}</p>
              <button
                type="button"
                className="organiser-button secondary-button"
                onClick={() => void activities.refetch()}
              >
                Retry
              </button>
            </div>
          )}
          {activities.isSuccess && !items.length && (
            <p className="organiser-empty">No activities yet. Create a draft to get started.</p>
          )}
          {!!items.length && (
            <ul className="activity-rows">
              {items.map((activity) => (
                <li key={activity.id}>
                  <button
                    type="button"
                    className="activity-row"
                    aria-pressed={editor?.id === activity.id}
                    onClick={() => showEditor(activity)}
                  >
                    <span className="activity-row-copy">
                      <strong>{activity.title}</strong>
                      <span>{dateFormat.format(new Date(activity.starts_at))}</span>
                      <span>
                        {activity.venue.name} ·{" "}
                        {categories.find(({ id }) => id === activity.category_id)?.name ??
                          "Activity"}
                      </span>
                    </span>
                    <span className={`activity-status status-${activity.status}`}>
                      {activity.status}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {activities.hasNextPage && (
            <button
              type="button"
              className="organiser-button secondary-button load-more"
              disabled={activities.isFetchingNextPage}
              onClick={() => void activities.fetchNextPage()}
            >
              {activities.isFetchingNextPage ? "Loading…" : "Load more"}
            </button>
          )}
        </section>
        {editor !== undefined && (
          <div className="organiser-detail">
            <ActivityEditor
              key={editor ? `${editor.id}:${editor.version}` : "new"}
              activity={editor}
              venues={[...uniqueVenues.values()]}
              onClose={() => showEditor(undefined)}
              onSaved={(activity, message) => {
                setEditor(activity);
                setNotice(message);
                void cache.invalidateQueries({ queryKey: key });
                void cache.invalidateQueries({
                  queryKey: activityKeys.roster(profile.id, activity.id),
                });
                void cache.invalidateQueries({
                  queryKey: activityKeys.attendance(profile.id, activity.id),
                });
              }}
            />
            {editor && (
              <ActivityRoster key={editor.id} activityId={editor.id} organiserId={profile.id} />
            )}
            {editor && (
              <ActivityAttendance key={editor.id} activityId={editor.id} organiserId={profile.id} />
            )}
          </div>
        )}
      </div>
    </>
  );
}
