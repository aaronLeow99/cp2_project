import { createApiClient, type components } from "@gatherx/api-client";
import type { ActivityFilters } from "./explore-filters";
import type { RecommendationEvent } from "./impressions";
import { AppError } from "../../lib/errors";
import { request } from "../auth/transport";

import type { Activity } from "../../lib/models";

export type { Activity };
export type ActivityPage = components["schemas"]["ActivityPage"];
export type HomeSection = components["schemas"]["HomeCategorySection"];
export type Recommendations = components["schemas"]["RecommendationList"];
export type CategoryPrefs = components["schemas"]["EffectiveCategoryPrefs"];
export type CategorySelection = components["schemas"]["CategorySelection"];
type Authorize = <T extends { response: Response }>(send: (token: string) => Promise<T>) => Promise<T>;

export function createDiscoveryApi(baseUrl: string, authorize: Authorize) {
  const api = createApiClient(baseUrl);
  const headers = (token: string) => ({ Authorization: `Bearer ${token}` });

  return {
    /** One page of published, not yet started activities, soonest first (the web's `listActivities`). */
    async list(filters: ActivityFilters, limit: number, cursor?: string, signal?: AbortSignal): Promise<ActivityPage> {
      const { data, response } = await authorize((token) => request((active) => api.GET("/api/v1/activities", {
        params: { query: { ...filters, limit, cursor } },
        headers: headers(token), credentials: "omit", signal: active,
      }), signal));
      if (response.status === 403) throw new AppError("errors:home.browseDenied");
      if (!data) throw new AppError("errors:home.listFailed");
      return data;
    },
    /** Home's category sections in the saved browse region; a category with no activity has none (ADR 0027). */
    async homeSections(perCategory: number, signal?: AbortSignal): Promise<HomeSection[]> {
      const { data, response } = await authorize((token) => request((active) => api.GET("/api/v1/activities/home-sections", {
        params: { query: { per_category: perCategory } },
        headers: headers(token), credentials: "omit", signal: active,
      }), signal));
      if (response.status === 403) throw new AppError("errors:home.browseDenied");
      if (!data) throw new AppError("errors:home.listFailed");
      return data.sections;
    },
    /** The 1 to 3 categories pinned for the user: saved ones, or the default from interests (D-19). */
    async categoryPrefs(signal?: AbortSignal): Promise<CategoryPrefs> {
      const { data } = await authorize((token) => request((active) => api.GET("/api/v1/users/me/category-prefs", {
        headers: headers(token), credentials: "omit", signal: active,
      }), signal));
      if (!data) throw new AppError("errors:home.listFailed");
      return data;
    },
    async saveCategories(body: CategorySelection): Promise<CategorySelection> {
      const { data } = await authorize((token) => request((active) => api.PUT("/api/v1/users/me/categories", {
        body, headers: headers(token), credentials: "omit", signal: active,
      })));
      if (!data) throw new AppError("errors:explore.pinsFailed");
      return data;
    },
    /** "For You": from the interests, in the saved browse region (ADR 0027); cards may carry an impression id (ADR 0015). */
    async recommendations(signal?: AbortSignal): Promise<Recommendations> {
      const { data } = await authorize((token) => request((active) => api.GET("/api/v1/recommendations", {
        params: { query: { browse: true } },
        headers: headers(token), credentials: "omit", signal: active,
      }), signal));
      if (!data) throw new AppError("errors:home.recommendationsFailed");
      return data;
    },
    /**
     * One batch of view and click events (at most 50). "rejected" means the server refused the batch
     * as a whole (422) and it must be dropped, not retried; other failures throw so the queue retries.
     */
    async sendEvents(events: RecommendationEvent[]): Promise<"accepted" | "rejected"> {
      const { response } = await authorize((token) => request((active) => api.POST("/api/v1/recommendations/events", {
        body: { events }, headers: headers(token), credentials: "omit", signal: active,
      })));
      if (response.status === 422) return "rejected";
      if (response.status !== 204) throw new Error(`events not accepted: ${response.status}`);
      return "accepted";
    },
    /** One activity as the server shows it to this viewer; null when it is not available to them. */
    async detail(id: string, signal?: AbortSignal): Promise<Activity | null> {
      const { data, response } = await authorize((token) => request((activeSignal) => api.GET("/api/v1/activities/{activity_id}", {
        params: { path: { activity_id: id } },
        headers: headers(token), credentials: "omit", signal: activeSignal,
      }), signal));
      if ([404, 422].includes(response.status)) return null;
      if (response.status === 403) throw new AppError("errors:home.browseDenied");
      if (!data) throw new AppError("errors:activity.loadFailed");
      return data;
    },
  };
}
