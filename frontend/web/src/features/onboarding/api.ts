import { useQuery } from "@tanstack/react-query";
import { api, browserMutation, type Profile, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";

export type Region = Schemas["RegionView"];
type Interest = Schemas["Interest"];

export const regionKeys = {
  all: ["regions"] as const,
  withEmpty: ["regions", "with-empty"] as const,
};

/** Seeded regions (country, states, areas); public, rarely change. */
export async function listRegions(): Promise<Region[]> {
  const { data } = await api.GET("/api/v1/regions");
  if (!data) throw new AppError("errors:onboarding.regionsFailed");
  return data.items;
}

export function useRegions(enabled = true) {
  return useQuery({
    queryKey: regionKeys.all,
    queryFn: listRegions,
    staleTime: 3_600_000,
    enabled,
  });
}

/** All 16 states and federal territories, also those with no area yet (ADR 0027). */
export async function listAllRegions(): Promise<Region[]> {
  const { data } = await api.GET("/api/v1/regions", { params: { query: { include_empty: true } } });
  if (!data) throw new AppError("errors:onboarding.regionsFailed");
  return data.items;
}

export function useAllRegions(enabled = true) {
  return useQuery({
    queryKey: regionKeys.withEmpty,
    queryFn: listAllRegions,
    staleTime: 3_600_000,
    enabled,
  });
}

/** What /onboarding sends (ADR 0027: onboarding no longer asks for a region). */
export interface OnboardingInput {
  username: string;
  interests: Interest[];
}

/**
 * Saves interests first and the username last: a profile with a username counts as onboarded,
 * so a failure in between leaves the user on /onboarding to try again (T-W1.06).
 */
export function saveOnboarding({ username, interests }: OnboardingInput): Promise<Profile> {
  return browserMutation(async (headers) => {
    const saved = await api.PUT("/api/v1/users/me/interests", { body: interests, headers });
    if (saved.response.status !== 200) throw new AppError("errors:onboarding.saveFailed");
    const { data, response } = await api.PATCH("/api/v1/users/me", {
      body: { username },
      headers,
    });
    // Also a reserved or former name: the backend does not say which (owner, 2026-12-11).
    if (response.status === 409) throw new AppError("errors:onboarding.usernameTaken");
    if (!data) throw new AppError("errors:onboarding.saveFailed");
    return data;
  });
}
