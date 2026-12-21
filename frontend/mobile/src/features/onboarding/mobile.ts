import { useQuery } from "@tanstack/react-query";

import { apiUrl, mobileSession } from "../auth/session";
import { createOnboardingApi } from "./api";

export const onboardingApi = createOnboardingApi(apiUrl, mobileSession.withAccessToken);

/** The seeded regions (country, states, areas): public, rarely change. */
export function useRegions() {
  return useQuery({ queryKey: ["regions"], queryFn: ({ signal }) => onboardingApi.regions(signal), staleTime: 3_600_000 });
}

/** Active categories in display order. */
export function useCategories() {
  return useQuery({ queryKey: ["categories"], queryFn: ({ signal }) => onboardingApi.categories(signal), staleTime: 3_600_000 });
}
