import { resources } from "@gatherx/i18n";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { api, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";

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
  price?: Schemas["PriceFilter"];
  from_at?: string;
  until_at?: string;
}

export const activityKeys = {
  categoryPrefs: ["category-prefs"] as const,
  detail: (slug: string) => ["activity", slug] as const,
  list: (filters: ActivityFilters, limit: number) => ["activities", filters, limit] as const,
};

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

export function useActivity(slug: string) {
  return useQuery({
    queryKey: activityKeys.detail(slug),
    queryFn: async () => {
      const { data, response } = await api.GET("/api/v1/activities/{activity_id}", {
        params: { path: { activity_id: slug } },
      });
      if (response.status === 404) return null;
      if (!data) throw new AppError("activity:loadFailed");
      return data;
    },
    staleTime: 30_000,
  });
}

/** The first `limit` activities matching the filters (For You category sections). */
export function useActivities(filters: ActivityFilters, limit: number, enabled = true) {
  return useQuery({
    queryKey: activityKeys.list(filters, limit),
    queryFn: () => listActivities(filters, limit),
    enabled,
  });
}

/** A paged feed with "Load more" (For You list tabs). */
export function useActivityFeed(filters: ActivityFilters, limit: number, enabled = true) {
  return useInfiniteQuery({
    queryKey: activityKeys.list(filters, limit),
    queryFn: ({ pageParam }) => listActivities(filters, limit, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled,
  });
}

/** The 1 to 3 categories pinned for the user: saved ones, or the default from interests (D-19). */
export async function getCategoryPrefs(): Promise<Schemas["EffectiveCategoryPrefs"]> {
  const { data } = await api.GET("/api/v1/users/me/category-prefs");
  if (!data) throw new AppError("errors:home.listFailed");
  return data;
}

export function useCategoryPrefs() {
  return useQuery({ queryKey: activityKeys.categoryPrefs, queryFn: getCategoryPrefs });
}
