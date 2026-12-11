import { useQuery } from "@tanstack/react-query";
import { api, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";

export type Recommendation = Schemas["RecommendationItem"];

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
