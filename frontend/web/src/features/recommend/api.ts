import { useQuery } from "@tanstack/react-query";
import { api, browserMutation, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";

export type Recommendation = Schemas["RecommendationItem"];
export type RecommendationEvent = Schemas["RecommendationEvent"];

export const recommendKeys = { list: ["recommendations"] as const };

/** For You cards. Every call writes a recommendation request row (ADR 0014). */
export async function getRecommendations(): Promise<Schemas["RecommendationList"]> {
  const { data } = await api.GET("/api/v1/recommendations");
  if (!data) throw new AppError("errors:home.recommendationsFailed");
  return data;
}

/**
 * Fetched once and kept: a refetch would log a new request and new impression ids, so it never
 * refetches on window focus, reconnect or a timer. Returning to / within 10 minutes reuses the
 * same list (T-W2.03 fetch policy).
 */
export function useRecommendations() {
  return useQuery({
    queryKey: recommendKeys.list,
    queryFn: getRecommendations,
    staleTime: 600_000,
    gcTime: 1_800_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: false,
    retry: false,
  });
}

/**
 * Sends one batch of view and click events (at most 50). "rejected" means the server refused the
 * batch as a whole (422) and it must be dropped, not retried. Other failures throw, so the caller
 * can retry. `keepalive` lets the request outlive the page (pagehide, a click that navigates).
 */
export function sendRecommendationEvents(
  events: RecommendationEvent[],
  keepalive = false,
): Promise<"accepted" | "rejected"> {
  return browserMutation(async (headers) => {
    const { response } = await api.POST("/api/v1/recommendations/events", {
      body: { events },
      headers,
      keepalive,
    });
    if (response.status === 422) return "rejected";
    if (response.status !== 204) throw new Error(`events not accepted: ${response.status}`);
    return "accepted";
  });
}
