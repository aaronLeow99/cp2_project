import { fetchReadiness } from "@gatherx/api-client";

export const readinessKey = (baseUrl: string) => ["status", "readiness", baseUrl] as const;

/** Readiness summary for the operations page, e.g. "db ok, redis ok" or "API unavailable". */
export function getReadiness(baseUrl: string, signal: AbortSignal): Promise<string> {
  return fetchReadiness(baseUrl, signal);
}
