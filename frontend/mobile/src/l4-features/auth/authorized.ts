// One signed-in request to the API: the Bearer token, the time limit, and one new try after a 401.
import { createApiClient } from "@gatherx/api-client";

import { apiUrl, mobileSession } from "./session";
import { request } from "./transport";

export type Result<T> = { data?: T; error?: unknown; response: Response };
export type Auth = { headers: { Authorization: string }; credentials: "omit"; signal: AbortSignal };

export const api = createApiClient(apiUrl);

export function authorized<T>(operation: (auth: Auth) => Promise<Result<T>>, signal?: AbortSignal, limit?: number): Promise<Result<T>> {
  return mobileSession.withAccessToken((token) =>
    request((active) => operation({ headers: { Authorization: `Bearer ${token}` }, credentials: "omit", signal: active }), signal, limit),
  );
}
