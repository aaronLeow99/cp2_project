export { isCategoryCode, type CategoryCode } from "@gatherx/i18n/metadata";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { api, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";
import { useSession } from "../auth/api";
import { privateKey } from "../auth/session-cache";
import { useRegions } from "../onboarding/api";

export type Category = Schemas["CategoryView"];

export const categoryKeys = { all: ["categories"] as const };

/** Active categories in display order (public endpoint, no session needed). */
export async function listCategories(): Promise<Category[]> {
  const { data } = await api.GET("/api/v1/categories");
  if (!data) throw new AppError("errors:categories.loadFailed");
  return data.items;
}

/** Categories rarely change: one fetch per hour is enough (the API caches for an hour too). */
export function useCategories() {
  return useQuery({ queryKey: categoryKeys.all, queryFn: listCategories, staleTime: 3_600_000 });
}

/** A tag for an activity: the categories it goes with and its name in every language (ADR 0026). */
export type Tag = Schemas["TagView"];

/** The tag catalogue. Only the forms need it, so it is read once someone opens the tags. */
export function useTagCatalogue(enabled: boolean) {
  return useQuery({
    queryKey: ["activity-tags"],
    enabled,
    staleTime: 3_600_000,
    queryFn: async ({ signal }): Promise<Tag[]> => {
      const { data } = await api.GET("/api/v1/activity-tags", { signal });
      if (!data) throw new AppError("activity:create.tagsFailed");
      return data;
    },
  });
}

/** Resolve a card's area ID using the public region catalogue (INV-20). */
export function useActivityAreaNames() {
  const { data } = useRegions();
  return useMemo(
    () => new Map(data?.filter(({ level }) => level === "area").map(({ id, name }) => [id, name])),
    [data],
  );
}

export type Activity = Schemas["ActivityView"];
/** The viewer's own hosted activities (Calendar, History). */
export interface ActivityFilters {
  mine?: boolean;
  from_at?: string;
  until_at?: string;
}
/** What Explore asks for, in the viewer's saved browse region (ADR 0027). */
export interface BrowseQuery {
  browse: true;
  /** Title search; 2 to 80 characters. */
  q?: string;
  category_id?: string;
  from_at?: string;
  until_at?: string;
  level?: Activity["level"];
  weekend?: boolean;
  time_of_day?: Schemas["TimeOfDay"];
  price?: Schemas["PriceFilter"];
  max_fee_minor_units?: number;
  min_seats_left?: number;
  sort?: Schemas["ActivitySort"];
}

export const activityKeys = {
  categoryPrefs: ["category-prefs"] as const,
  /** Under "activities", so a join, a new activity or a cancellation refreshes them too. */
  home: (perCategory: number) => ["activities", "home", perCategory] as const,
  browse: (query: BrowseQuery) => ["activities", "browse", query] as const,
  count: (query: BrowseQuery) => ["activities", "count", query] as const,
  detail: (reference: string) => ["activity", reference] as const,
};

/**
 * One activity by its public slug (or UUID), projected for the viewer (INV-20). Null when it does
 * not exist or the viewer may not see it (404): the page shows "not found", not an error.
 */
export async function getActivity(
  reference: string,
  signal?: AbortSignal,
): Promise<Activity | null> {
  const { data, response } = await api.GET("/api/v1/activities/{activity_id}", {
    params: { path: { activity_id: reference } },
    signal,
  });
  if (response.status === 404) return null;
  if (!data) throw new AppError("errors:activity.loadFailed");
  return data;
}

/**
 * One activity for its page. Seats and the viewer's place change while the page is open, and
 * the page refetches on focus to recover updates even while realtime is disconnected.
 */
export function useActivity(reference: string, enabled = true) {
  const account = useSession().data?.id;
  return useQuery({
    ...detailQuery(account, reference),
    enabled: enabled && Boolean(account),
    refetchOnWindowFocus: "always",
  });
}

const detailQuery = (account: string | undefined, reference: string) => ({
  queryKey: privateKey(account, ...activityKeys.detail(reference)),
  queryFn: () => getActivity(reference),
  staleTime: 30_000,
});

/** Reads an activity on a press, before its panel opens (ui-spec 9.3). */
export function useReadActivity(): (reference: string) => void {
  const client = useQueryClient();
  const account = useSession().data?.id;
  return useCallback(
    (reference) => {
      if (account) void client.prefetchQuery(detailQuery(account, reference));
    },
    [account, client],
  );
}

/** What the lists on screen already know about an activity, taken once when its panel opens. */
export function useListedActivity(slug: string): Activity | undefined {
  const client = useQueryClient();
  const account = useSession().data?.id;
  const [listed] = useState(() =>
    [["activities"], ["recommendations"]]
      .flatMap((key) => client.getQueriesData({ queryKey: privateKey(account, ...key) }))
      .flatMap(([, data]) => activitiesIn(data))
      .find((activity) => activity.public_slug === slug),
  );
  return listed;
}

/** The activities of one cached list. Counts and the calendar's events have none. */
function activitiesIn(data: unknown): Activity[] {
  type Listed = { items?: (Activity | { activity: Activity })[] } | undefined;
  type Cached = { pages?: Listed[]; sections?: Listed[] } | undefined;
  const lists = (data as Cached)?.pages ?? (data as Cached)?.sections ?? [data as Listed];
  return lists.flatMap((page) =>
    (page?.items ?? []).map((item) => ("activity" in item ? item.activity : item)),
  );
}

/** One page of published, not yet started activities, soonest first. */
export async function listActivities(
  filters: ActivityFilters | BrowseQuery,
  limit: number,
  cursor?: string,
  signal?: AbortSignal,
): Promise<Schemas["ActivityPage"]> {
  const { data } = await api.GET("/api/v1/activities", {
    params: { query: { ...filters, limit, cursor } },
    signal,
  });
  if (!data) throw new AppError("errors:home.listFailed");
  return data;
}

/** Home's sections: up to `perCategory` activities of each category that has any, soonest first. */
export function useHomeSections(perCategory: number) {
  const account = useSession().data?.id;
  return useQuery({
    queryKey: privateKey(account, ...activityKeys.home(perCategory)),
    queryFn: async (): Promise<Schemas["HomeCategorySections"]> => {
      const { data } = await api.GET("/api/v1/activities/home-sections", {
        params: { query: { per_category: perCategory } },
      });
      if (!data) throw new AppError("errors:home.listFailed");
      return data;
    },
    enabled: Boolean(account),
  });
}

/**
 * Explore's list, page by page. While a changed filter is on its way the old cards stay
 * (`isPlaceholderData`). The pages are kept for half an hour, so Back finds the same list, also
 * after "Load more".
 */
export function useActivityFeed(query: BrowseQuery, limit: number, enabled = true) {
  const account = useSession().data?.id;
  return useInfiniteQuery({
    queryKey: privateKey(account, ...activityKeys.browse(query)),
    queryFn: ({ pageParam }) => listActivities(query, limit, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled: enabled && Boolean(account),
    gcTime: 1_800_000,
    // Never the cards of another account.
    placeholderData: (previous, before) => (before?.queryKey[1] === account ? previous : undefined),
  });
}
export type ActivityFeed = ReturnType<typeof useActivityFeed>;

/** How many activities a list would have. */
export function countQuery(account: string | undefined, query: BrowseQuery) {
  return {
    queryKey: privateKey(account, ...activityKeys.count(query)),
    queryFn: async () => (await listActivities(query, 1)).total_count ?? 0,
    enabled: Boolean(account),
    staleTime: 30_000,
  };
}

/** The 1 to 3 categories pinned for the user: saved ones, or the default from interests (D-19). */
export async function getCategoryPrefs(): Promise<Schemas["EffectiveCategoryPrefs"]> {
  const { data } = await api.GET("/api/v1/users/me/category-prefs");
  if (!data) throw new AppError("errors:home.listFailed");
  return data;
}

export function useCategoryPrefs() {
  const account = useSession().data?.id;
  return useQuery({
    queryKey: privateKey(account, ...activityKeys.categoryPrefs),
    queryFn: getCategoryPrefs,
    enabled: Boolean(account),
  });
}

export type CategorySelection = Schemas["CategorySelection"];
export async function saveCategories(body: CategorySelection, headers: HeadersInit) {
  const { data } = await api.PUT("/api/v1/users/me/categories", { body, headers });
  if (!data) throw new AppError("errors:explore.pinsFailed");
  return data;
}
