import { createApiClient, type components } from "@gatherx/api-client";
import type { Registration, SessionTransport, StoredSession } from "./controller";

type TokenPair = components["schemas"]["TokenPair"];

function stored(pair: TokenPair): StoredSession {
  return { accessToken: pair.access_token, refreshToken: pair.refresh_token };
}

export async function request<T>(send: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(abort, 8000);
  try {
    return await send(controller.signal);
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error("Could not reach the server. Check your connection and try again.");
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
      if (!data) throw new Error("Could not load your account. Try again.");
      return data;
    },
    async register(body) {
      const { response } = await request((signal) => api.POST("/api/v1/auth/register", {
        body, credentials: "omit", signal,
      }));
      if (response.status === 422) throw new Error("Enter a valid email and a password of at least 12 characters.");
      if (response.status === 429) throw new Error("Too many attempts. Wait a minute and try again.");
      if (response.status !== 202) throw new Error("Could not create your account. Try again.");
    },
    async signIn(body) {
      const { data, response } = await request((signal) => api.POST("/api/v1/auth/login", {
        body, credentials: "omit", signal,
      }));
      if (response.status === 401) throw new Error("Check your email and password and try again.");
      if (response.status === 429) throw new Error("Too many attempts. Wait a minute and try again.");
      if (!data) throw new Error("Could not sign you in. Try again.");
      return stored(data);
    },
    async refresh(refreshToken) {
      const { data, response } = await request((signal) => api.POST("/api/v1/auth/refresh", {
        body: { refresh_token: refreshToken }, credentials: "omit", signal,
      }));
      if (response.status === 401) return null;
      if (!data) throw new Error("Could not refresh your session. Try again.");
      return stored(data);
    },
    async signOut(refreshToken) {
      const { response } = await request((signal) => api.POST("/api/v1/auth/logout", {
        body: { refresh_token: refreshToken }, credentials: "omit", signal,
      }));
      if (response.status !== 204) throw new Error("The server could not end the session.");
    },
  };
}
