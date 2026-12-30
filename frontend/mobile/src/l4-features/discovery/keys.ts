// The query keys of the activity lists. No React Native APIs, so tests/mobile/browse-region.test.mjs can
// run them.
import type { QueryClient } from "@tanstack/react-query";

import type { ActivityFilters } from "./explore-filters";

const browse = ["activities", "browse"] as const;
const homeSections = ["activities", "home-sections"] as const;

export const activityKeys = {
  categoryPrefs: ["category-prefs"] as const,
  recommendations: ["recommendations"] as const,
  detail: (id: string) => ["activity", id] as const,
  browse: (filters: ActivityFilters, limit: number) => [...browse, filters, limit] as const,
  /** Under `browse`: a new region changes the counts too. */
  browseCount: (filters: ActivityFilters) => [...browse, "count", filters] as const,
  homeSections: (perCategory: number) => [...homeSections, perCategory] as const,
};

/**
 * Reads Home and Explore again for a new browse region (ADR 0027). They are emptied first: cards of the
 * old region must not stand under the new region's name, also when the new lists do not arrive.
 */
export function showNewRegion(client: QueryClient): void {
  for (const queryKey of [activityKeys.recommendations, homeSections, browse]) void client.resetQueries({ queryKey });
}
