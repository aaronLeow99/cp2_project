import { useQuery } from "@tanstack/react-query";

import { apiUrl, mobileSession } from "../auth/session";
import { createOnboardingApi } from "./api";

export const onboardingApi = createOnboardingApi(apiUrl, mobileSession.withAccessToken);

/** The seeded regions (country, states, areas): public, rarely change. */
export function useRegions() {
  return useQuery({ queryKey: ["regions"], queryFn: ({ signal }) => onboardingApi.regions(signal), staleTime: 3_600_000 });
}

/** All 16 states and federal territories, also those without areas (ADR 0027). */
export function useAllRegions(enabled: boolean) {
  return useQuery({ queryKey: ["regions", "with-empty"], queryFn: ({ signal }) => onboardingApi.regions(signal, true), staleTime: 3_600_000, enabled });
}

/** Active categories in display order. */
export function useCategories() {
  return useQuery({ queryKey: ["categories"], queryFn: ({ signal }) => onboardingApi.categories(signal), staleTime: 3_600_000 });
}
