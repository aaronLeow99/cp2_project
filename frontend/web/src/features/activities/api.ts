import { resources } from "@gatherx/i18n";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, browserMutation, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";
import { useSession } from "../auth/api";
import { isCurrentAccount, privateKey } from "../auth/session-cache";

export type Category = Schemas["CategoryView"];
/** A category code with a display name in the `categories` i18n namespace. */
export type CategoryCode = keyof (typeof resources)["en"]["categories"];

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

/** Whether the code has a translated display name; otherwise show the API's English `name`. */
export function isCategoryCode(code: string): code is CategoryCode {
  return Object.hasOwn(resources.en.categories, code);
}

export type Activity = Schemas["ActivityView"];
/** The filters a For You list sends; the cursor and page size are added per page. */
export interface ActivityFilters {
  category_id?: string;
  area_id?: string;
  /** Title search (Search page); 2 to 80 characters. */
  q?: string;
  price?: Schemas["PriceFilter"];
  from_at?: string;
  until_at?: string;
}

export const activityKeys = {
  categoryPrefs: ["category-prefs"] as const,
  list: (filters: ActivityFilters, limit: number) => ["activities", filters, limit] as const,
  detail: (reference: string) => ["activity", reference] as const,
};

/**
 * One activity by its public slug (or UUID), projected for the viewer (INV-20). Null when it does
 * not exist or the viewer may not see it (404): the page shows "not found", not an error.
 */
export async function getActivity(reference: string): Promise<Activity | null> {
  const { data, response } = await api.GET("/api/v1/activities/{activity_id}", {
    params: { path: { activity_id: reference } },
  });
  if (response.status === 404) return null;
  if (!data) throw new AppError("errors:activity.loadFailed");
  return data;
}

/**
 * One activity for its page. Seats and the viewer's place change while the page is open, and
 * realtime updates arrive only in T-W4.02, so the page refetches whenever the window regains
 * focus (T-W3.02).
 */
export function useActivity(reference: string) {
  const account = useSession().data?.id;
  return useQuery({
    queryKey: privateKey(account, ...activityKeys.detail(reference)),
    queryFn: () => getActivity(reference),
    enabled: Boolean(account),
    staleTime: 30_000,
    refetchOnWindowFocus: "always",
  });
}

/** One page of published, not yet started activities, soonest first. */
export async function listActivities(
  filters: ActivityFilters,
  limit: number,
  cursor?: string,
): Promise<Schemas["ActivityPage"]> {
  const { data } = await api.GET("/api/v1/activities", {
    params: { query: { ...filters, limit, cursor } },
  });
  if (!data) throw new AppError("errors:home.listFailed");
  return data;
}

/** The first `limit` activities matching the filters (For You category sections). */
export function useActivities(filters: ActivityFilters, limit: number, enabled = true) {
  const account = useSession().data?.id;
  return useQuery({
    queryKey: privateKey(account, ...activityKeys.list(filters, limit)),
    queryFn: () => listActivities(filters, limit),
    enabled: enabled && Boolean(account),
  });
}

/** A paged feed with "Load more" (For You list tabs). */
export function useActivityFeed(filters: ActivityFilters, limit: number, enabled = true) {
  const account = useSession().data?.id;
  return useInfiniteQuery({
    queryKey: privateKey(account, ...activityKeys.list(filters, limit)),
    queryFn: ({ pageParam }) => listActivities(filters, limit, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled: enabled && Boolean(account),
  });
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

type CategoryPrefs = Schemas["EffectiveCategoryPrefs"];

/**
 * Replaces the pins, in order. The API's rules apply as they are: 1 to 3 ids, no duplicates, each
 * an existing category (422 otherwise).
 */
export function saveCategoryPrefs(ids: string[]): Promise<CategoryPrefs> {
  return browserMutation(async (headers) => {
    const { data } = await api.PUT("/api/v1/users/me/category-prefs", {
      body: { category_ids: ids },
      headers,
    });
    if (!data) throw new AppError("errors:explore.pinsFailed");
    return { category_ids: data.category_ids, is_default: false };
  });
}

/**
 * Saves the pins optimistically (web_architecture section 5): Explore's tabs and For You's sections
 * change at once and go back if the request fails.
 */
export function useSaveCategoryPrefs() {
  const account = useSession().data?.id;
  const client = useQueryClient();
  const key = privateKey(account, ...activityKeys.categoryPrefs);
  return useMutation({
    mutationFn: saveCategoryPrefs,
    onMutate: async (ids: string[]) => {
      await client.cancelQueries({ queryKey: key });
      const previous = client.getQueryData<CategoryPrefs>(key);
      if (isCurrentAccount(client, account)) {
        client.setQueryData<CategoryPrefs>(key, { category_ids: ids, is_default: false });
      }
      return { previous };
    },
    onError: (_error, _ids, context) => {
      if (isCurrentAccount(client, account)) client.setQueryData(key, context?.previous);
    },
    onSuccess: (saved) => {
      if (isCurrentAccount(client, account)) client.setQueryData(key, saved);
    },
  });
}
