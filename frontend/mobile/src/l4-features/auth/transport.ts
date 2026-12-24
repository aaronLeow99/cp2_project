import { createApiClient, type components } from "@gatherx/api-client";
import { connection } from "../../lib/connection";
import { AppError, NetworkError } from "../../lib/errors";
import type { Registration, SessionTransport, StoredSession } from "./controller";

type TokenPair = components["schemas"]["TokenPair"];

function stored(pair: TokenPair): StoredSession {
  return { accessToken: pair.access_token, refreshToken: pair.refresh_token };
}

/** `limit` is how long an answer may take, in ms; only an upload needs more than the usual 8 s. */
export async function request<T>(send: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal, limit = 8000): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(abort, limit);
  try {
    const answer = await send(controller.signal);
    connection.answered();
    return answer;
  } catch (error) {
    if (signal?.aborted) throw error;
    connection.failed();
    throw new NetworkError();
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

export function createMobileTransport(baseUrl: string): SessionTransport & {
  register(data: Registration): Promise<void>;
} {
  const api = createApiClient(baseUrl);
  return {
    async profile(accessToken) {
      const { data, response } = await request((signal) => api.GET("/api/v1/users/me", {
        headers: { Authorization: `Bearer ${accessToken}` },
        credentials: "omit",
        signal,
      }));
      if (response.status === 401) return null;
      if (!data) throw new AppError("errors:session.profileFailed");
      return data;
    },
    async register(body) {
      const { response } = await request((signal) => api.POST("/api/v1/auth/register", {
        body, credentials: "omit", signal,
      }));
      if (response.status === 422) throw new AppError("errors:auth.registerInvalid");
      if (response.status === 429) throw new AppError("errors:auth.tooManyAttempts");
      if (response.status !== 202) throw new AppError("errors:auth.registerFailed");
    },
    async signIn(body) {
      const { data, response } = await request((signal) => api.POST("/api/v1/auth/login", {
        body, credentials: "omit", signal,
      }));
      if (response.status === 401) throw new AppError("errors:auth.badCredentials");
      if (response.status === 429) throw new AppError("errors:auth.tooManyAttempts");
      if (!data) throw new AppError("errors:auth.signInFailed");
      return stored(data);
    },
    async refresh(refreshToken) {
      const { data, response } = await request((signal) => api.POST("/api/v1/auth/refresh", {
        body: { refresh_token: refreshToken }, credentials: "omit", signal,
      }));
      if (response.status === 401) return null;
      if (!data) throw new AppError("errors:session.refreshFailed");
      return stored(data);
    },
    async signOut(refreshToken) {
      const { response } = await request((signal) => api.POST("/api/v1/auth/logout", {
        body: { refresh_token: refreshToken }, credentials: "omit", signal,
      }));
      if (response.status !== 204) throw new AppError("errors:auth.signOutFailed");
    },
  };
}
