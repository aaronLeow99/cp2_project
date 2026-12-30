import { useInfiniteQuery, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import { meKey } from "../../lib/query";
import { viewerOf } from "../../lib/viewer";
import { apiUrl, mobileSession } from "../auth/session";
import { useRegions } from "../onboarding/mobile";
import { listUpcomingRsvps } from "../rsvp/api";
import { createDiscoveryApi, type CategorySelection } from "./api";
import type { ActivityFilters } from "./explore-filters";
import { activityKeys } from "./keys";

export const discoveryApi = createDiscoveryApi(apiUrl, mobileSession.withAccessToken);

/** A place that others can change: the seats move while the viewer waits or holds an offer. */
const WAITING_MS = 15_000;

/** One activity for its screen, read again when the app returns and while the viewer waits. */
export function useActivity(id: string, enabled = true) {
  return useQuery({
    queryKey: activityKeys.detail(id),
    enabled,
    queryFn: ({ signal }) => discoveryApi.detail(id, signal),
    refetchOnWindowFocus: "always",
    refetchInterval: ({ state }) => {
      const kind = state.data ? viewerOf(state.data).role.kind : "visitor";
      return kind === "waitlisted" || kind === "offered" ? WAITING_MS : false;
    },
  });
}

/** Home's category sections, each with its first `perCategory` activities. */
export function useHomeSections(perCategory: number) {
  return useQuery({
    queryKey: activityKeys.homeSections(perCategory),
    queryFn: ({ signal }) => discoveryApi.homeSections(perCategory, signal),
  });
}

/**
 * Explore's paged feed with "Load more". While a changed filter is on its way the last list stays
 * (`isPlaceholderData`), but not one of another region: `showNewRegion` empties those.
 */
export function useActivityFeed(filters: ActivityFilters, limit: number, enabled = true) {
  return useInfiniteQuery({
    queryKey: activityKeys.browse(filters, limit),
    queryFn: ({ pageParam, signal }) => discoveryApi.list(filters, limit, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled,
    placeholderData: (previous) => previous,
  });
}
export type ActivityFeed = ReturnType<typeof useActivityFeed>;

/** How many activities each of these lists would have. */
export function useActivityCounts(lists: readonly ActivityFilters[]) {
  return useQueries({
    queries: lists.map((filters) => ({
      queryKey: activityKeys.browseCount(filters),
      queryFn: async ({ signal }: { signal: AbortSignal }) => (await discoveryApi.list(filters, 1, undefined, signal)).total_count ?? 0,
      staleTime: 30_000,
    })),
  });
}

/** The 1 to 3 categories pinned for the user: saved ones, or the default from interests (D-19). */
export function useCategoryPrefs() {
  return useQuery({ queryKey: activityKeys.categoryPrefs, queryFn: ({ signal }) => discoveryApi.categoryPrefs(signal) });
}

/**
 * For You: the same list within the cache window. Focus, reconnects and timers do not
 * replace it while someone is browsing (the web's T-W2.03 fetch policy).
 * Only a list that failed to load is read again when the connection is back.
 */
export function useRecommendations() {
  return useQuery({
    queryKey: activityKeys.recommendations,
    queryFn: ({ signal }) => discoveryApi.recommendations(signal),
    staleTime: 600_000,
    gcTime: 1_800_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: (query) => (query.state.status === "error" ? "always" : false),
    refetchInterval: false,
    retry: false,
  });
}

/** An area's name from the public region catalogue, for the cards. */
export function useActivityAreaNames() {
  const { data } = useRegions();
  return useMemo(
    () => new Map(data?.filter(({ level }) => level === "area").map(({ id, name }) => [id, name])),
    [data],
  );
}

export const upcomingKey = (limit: number) => ["rsvps", "upcoming", limit] as const;

/** The user's active RSVPs that have not started yet, soonest first. */
export function useUpcomingRsvps(limit: number) {
  return useQuery({ queryKey: upcomingKey(limit), queryFn: ({ signal }) => listUpcomingRsvps(limit, signal) });
}

/** Saves the interests, levels and ordered pins together, then refreshes what depends on them. */
export function useSaveCategories() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CategorySelection) => discoveryApi.saveCategories(body),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: meKey }),
        client.invalidateQueries({ queryKey: activityKeys.categoryPrefs }),
        client.invalidateQueries({ queryKey: activityKeys.recommendations }),
      ]);
    },
  });
}
