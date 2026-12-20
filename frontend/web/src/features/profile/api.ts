import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, browserMutation, restoreSession, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";
import { getActivity, listActivities, type Activity } from "../activities/api";
import { isCurrentAccount, sessionKeys } from "../auth/session-cache";
import { profileKeys } from "./keys";

export type ProfileView = Schemas["ProfileView"];
export type HistoryItem = Schemas["HistoryItem"];
export type ProfileStats = Pick<Schemas["ProfileStats"], "heatmap" | "categories">;
export type ProfileBadge = Schemas["EarnedBadge"];

const VISIBLE_PAGE_OPTIONS = { refetchOnWindowFocus: "always", gcTime: 0 } as const;

async function getProfile(username: string, signal: AbortSignal): Promise<ProfileView | null> {
  // Only real usernames belong on the public endpoint. In particular, "me" has its own API.
  if (!/^[a-z0-9_]{3,20}$/.test(username)) return null;
  const read = () =>
    api.GET("/api/v1/users/{username}", {
      params: { path: { username } },
      cache: "no-store",
      signal,
    });
  let answer = await read();
  if (answer.response.status === 401 && !signal.aborted && (await restoreSession())) {
    answer = await read();
  }
  if (answer.response.status === 404) return null;
  if (!answer.data) throw new AppError("profile:loadFailed");
  return answer.data;
}

export function useProfileHeader(account: string | undefined, username: string) {
  return useQuery({
    ...VISIBLE_PAGE_OPTIONS,
    queryKey: profileKeys(account, username).header,
    queryFn: ({ signal }) => getProfile(username, signal),
    refetchOnMount: "always",
  });
}

export function useProfileHistory(account: string | undefined, username: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: profileKeys(account, username).history,
    enabled,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const { data, response } = await api.GET("/api/v1/users/{username}/history", {
        params: { path: { username }, query: { cursor: pageParam } },
        cache: "no-store",
        signal,
      });
      if (response.status === 404) return null;
      if (!data) throw new AppError("profile:loadFailed");
      return data;
    },
    getNextPageParam: (page) => page?.next_cursor ?? undefined,
  });
}

export function useProfileStats(account: string | undefined, username: string, enabled: boolean) {
  return useQuery({
    queryKey: profileKeys(account, username).stats,
    enabled,
    queryFn: async ({ signal }): Promise<ProfileStats | null> => {
      const { data, response } = await api.GET("/api/v1/users/{username}/stats", {
        params: { path: { username } },
        cache: "no-store",
        signal,
      });
      if (response.status === 404) return null;
      if (!data) throw new AppError("profile:loadFailed");
      return { heatmap: data.heatmap, categories: data.categories };
    },
  });
}

export function useProfileBadges(account: string | undefined, username: string, enabled: boolean) {
  return useQuery({
    ...VISIBLE_PAGE_OPTIONS,
    queryKey: profileKeys(account, username).badges,
    enabled,
    queryFn: async ({ signal }): Promise<ProfileBadge[] | null> => {
      const { data, response } = await api.GET("/api/v1/users/{username}/badges", {
        params: { path: { username } },
        cache: "no-store",
        signal,
      });
      if (response.status === 404) return null;
      if (!data) throw new AppError("badges:loadFailed");
      return data.items;
    },
  });
}

const GROUP_LIMIT = 3;
const groupIsOpen = (activity: Activity, now: string) =>
  activity.status === "published" && Date.parse(activity.ends_at) > Date.parse(now);

async function hostedGroups(now: string, signal: AbortSignal) {
  const groups: Activity[] = [];
  let cursor: string | undefined;
  do {
    const page = await listActivities({ mine: true, from_at: now }, 20, cursor, signal);
    groups.push(...page.items.filter((item) => groupIsOpen(item, now)));
    cursor = page.next_cursor ?? undefined;
  } while (cursor && groups.length < GROUP_LIMIT);
  return groups.slice(0, GROUP_LIMIT);
}

async function confirmedGroups(now: string, hosted: Activity[], signal: AbortSignal) {
  const hostedIds = new Set(hosted.map((activity) => activity.id));
  const candidates: { id: string; starts: number }[] = [];
  let cursor: string | undefined;
  do {
    const { data } = await api.GET("/api/v1/users/me/rsvps", {
      params: { query: { cursor, limit: 100 } },
      signal,
    });
    if (!data) throw new AppError("profile:loadFailed");
    for (const booking of data.items) {
      if (booking.status === "confirmed" && !hostedIds.has(booking.activity_id)) {
        candidates.push({
          id: booking.activity_id,
          starts: Date.parse(booking.activity_starts_at),
        });
      }
    }
    cursor = data.next_cursor ?? undefined;
  } while (cursor);

  candidates.sort((a, b) => a.starts - b.starts);
  const groups: Activity[] = [];
  for (let i = 0; i < candidates.length && groups.length < GROUP_LIMIT; i += 8) {
    const batch = await Promise.all(
      candidates.slice(i, i + 8).map(({ id }) => getActivity(id, signal)),
    );
    groups.push(
      ...batch.filter((item): item is Activity =>
        Boolean(item && groupIsOpen(item, now) && item.viewer?.rsvp?.status === "confirmed"),
      ),
    );
  }
  return groups.slice(0, GROUP_LIMIT);
}

export function useProfileGroups(account: string | undefined, username: string, enabled: boolean) {
  return useQuery({
    queryKey: profileKeys(account, username).groups,
    enabled: Boolean(account) && enabled,
    queryFn: async ({ signal }) => {
      const now = new Date().toISOString();
      const hosted = await hostedGroups(now, signal);
      const confirmed = await confirmedGroups(now, hosted, signal);
      return [...hosted, ...confirmed]
        .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
        .slice(0, GROUP_LIMIT);
    },
  });
}

type ProfileEdits = { display_name: string; bio: string };

export function useSaveProfile(account: string, username: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ProfileEdits) =>
      browserMutation(async (headers) => {
        if (!isCurrentAccount(client, account)) throw new AppError("profile:edit.failed");
        const { data } = await api.PATCH("/api/v1/users/me", { body, headers });
        if (!data) throw new AppError("profile:edit.failed");
        return data;
      }),
    onSuccess: async (saved) => {
      const key = profileKeys(account, username).header;
      await client.cancelQueries({ queryKey: key });
      if (!isCurrentAccount(client, account)) return;
      client.setQueryData(sessionKeys.session, saved);
      client.setQueryData<ProfileView | null>(key, (view) =>
        view
          ? {
              ...view,
              display_name: saved.display_name,
              bio: saved.bio ?? null,
            }
          : view,
      );
    },
  });
}
