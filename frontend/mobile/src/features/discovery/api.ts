import { createApiClient, type components } from "@gatherx/api-client";
import type { DiscoveryFilters } from "./filters";
import { request } from "../auth/transport";

export type Activity = components["schemas"]["ActivityView"];
type Authorize = <T extends { response: Response }>(send: (token: string) => Promise<T>) => Promise<T>;

export function createDiscoveryApi(baseUrl: string, authorize: Authorize) {
  const api = createApiClient(baseUrl);
  const headers = (token: string) => ({ Authorization: `Bearer ${token}` });

  return {
    async search(filters: DiscoveryFilters, cursor: string | null, signal?: AbortSignal) {
      const { data, response } = await authorize((token) => request((activeSignal) => api.GET("/api/v1/activities", {
        params: { query: { ...filters, cursor: cursor ?? undefined } },
        headers: headers(token), credentials: "omit", signal: activeSignal,
      }), signal));
      if (response.status === 403) throw new Error("This account cannot browse activities.");
      if (!data) throw new Error("Could not load activities. Try again.");
      return data;
    },
    async detail(id: string, signal?: AbortSignal): Promise<Activity | null> {
      const { data, response } = await authorize((token) => request((activeSignal) => api.GET("/api/v1/activities/{activity_id}", {
        params: { path: { activity_id: id } },
        headers: headers(token), credentials: "omit", signal: activeSignal,
      }), signal));
      if ([404, 422].includes(response.status)) return null;
      if (response.status === 403) throw new Error("This account cannot browse activities.");
      if (!data) throw new Error("Could not load this activity. Try again.");
      return data.status === "published" ? data : null;
    },
  };
}
