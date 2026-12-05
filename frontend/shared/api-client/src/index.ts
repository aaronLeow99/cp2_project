import createClient from "openapi-fetch";
import type { paths } from "./generated/schema";

export async function fetchReadiness(baseUrl: string, signal: AbortSignal): Promise<string> {
  const client = createClient<paths>({ baseUrl });
  const { data, error } = await client.GET("/health/ready", { signal });
  if (data) {
    return `db ${data.db}, redis ${data.redis}`;
  }
  const checks = error?.error.details;
  if (checks?.db && checks.redis) {
    return `db ${checks.db}, redis ${checks.redis}`;
  }
  return "API unavailable";
}
