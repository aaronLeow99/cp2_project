// The onboarding requests (the web's features/onboarding/api.ts): the region and category
// catalogues are public; saving needs the signed-in user's Bearer token.
import { createApiClient, type components } from "@gatherx/api-client";

import { AppError } from "../../lib/errors";
import { request } from "../auth/transport";

export type Region = components["schemas"]["RegionView"];
export type Category = components["schemas"]["CategoryView"];
export type Interest = components["schemas"]["Interest"];
export type Profile = components["schemas"]["Profile"];

type Authorize = <T extends { response: Response }>(send: (token: string) => Promise<T>) => Promise<T>;

/** What the onboarding form sends; it asks no region (ADR 0027). */
export type OnboardingInput = { username: string; interests: Interest[] };

export function createOnboardingApi(baseUrl: string, authorize: Authorize) {
  const api = createApiClient(baseUrl);
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  return {
    /** `withEmpty`: also the states that have no areas yet, for the browse region. */
    async regions(signal?: AbortSignal, withEmpty = false): Promise<Region[]> {
      const params = withEmpty ? { query: { include_empty: true } } : {};
      const { data } = await request((active) => api.GET("/api/v1/regions", { params, credentials: "omit", signal: active }), signal);
      if (!data) throw new AppError("errors:onboarding.regionsFailed");
      return data.items;
    },
    async categories(signal?: AbortSignal): Promise<Category[]> {
      const { data } = await request((active) => api.GET("/api/v1/categories", { credentials: "omit", signal: active }), signal);
      if (!data) throw new AppError("errors:categories.loadFailed");
      return data.items;
    },
    /**
     * Saves the interests first and the username last: a profile with a username counts as
     * onboarded, so a failure in between leaves the user on this screen to try again.
     */
    async save({ username, interests }: OnboardingInput): Promise<Profile> {
      const saved = await authorize((token) =>
        request((signal) =>
          api.PUT("/api/v1/users/me/interests", { body: interests, headers: bearer(token), credentials: "omit", signal }),
        ),
      );
      if (saved.response.status !== 200) throw new AppError("errors:onboarding.saveFailed");
      const { data, response } = await authorize((token) =>
        request((signal) =>
          api.PATCH("/api/v1/users/me", { body: { username }, headers: bearer(token), credentials: "omit", signal }),
        ),
      );
      // A reserved or former name looks the same: the backend does not say which.
      if (response.status === 409) throw new AppError("errors:onboarding.usernameTaken");
      if (!data) throw new AppError("errors:onboarding.saveFailed");
      return data;
    },
  };
}
