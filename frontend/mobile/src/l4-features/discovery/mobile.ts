import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import { meKey } from "../../lib/query";
import { viewerOf } from "../../lib/viewer";
import { useMe } from "../auth/use-me";
import { apiUrl, mobileSession } from "../auth/session";
import { useRegions } from "../onboarding/mobile";
import { listUpcomingRsvps } from "../rsvp/api";
import { createDiscoveryApi, type CategorySelection } from "./api";
import { resolveArea } from "./area-filter";
import type { ActivityFilters } from "./explore-filters";

export const discoveryApi = createDiscoveryApi(apiUrl, mobileSession.withAccessToken);

export const activityKeys = {
  categoryPrefs: ["category-prefs"] as const,
  recommendations: ["recommendations"] as const,
  detail: (id: string) => ["activity", id] as const,
  list: (filters: ActivityFilters, limit: number) => ["activities", filters, limit] as const,
};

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

/** The first `limit` activities matching the filters (For You category sections). */
export function useActivities(filters: ActivityFilters, limit: number, enabled = true) {
  return useQuery({
    queryKey: activityKeys.list(filters, limit),
    queryFn: ({ signal }) => discoveryApi.list(filters, limit, undefined, signal),
    enabled,
  });
}

/** A paged feed with "Load more" (Explore, Search, For You). */
export function useActivityFeed(filters: ActivityFilters, limit: number, enabled = true) {
  return useInfiniteQuery({
    queryKey: activityKeys.list(filters, limit),
    queryFn: ({ pageParam, signal }) => discoveryApi.list(filters, limit, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled,
  });
}

/** The 1 to 3 categories pinned for the user: saved ones, or the default from interests (D-19). */
export function useCategoryPrefs() {
  return useQuery({ queryKey: activityKeys.categoryPrefs, queryFn: ({ signal }) => discoveryApi.categoryPrefs(signal) });
}

/**
 * "Picked for you": the same list within the cache window. Focus, reconnects and timers do not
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

/** The area filter for a choice (a region id, "all" or null for the home area). */
export function useAreaFilter(choice: string | null) {
  const me = useMe();
  const regions = useRegions();
  return resolveArea(choice, regions.data, regions.isPending, me.data?.home_area_id);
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
