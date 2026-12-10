import { createApiClient, type components } from "@gatherx/api-client";

/**
 * The browser's single API client and session plumbing: CSRF header, cross-tab session lock and
 * the single-flight refresh. Tokens live in httpOnly cookies; this module never reads them.
 * Feature code calls the backend through src/features/<feature>/api.ts, which uses these helpers.
 */

export type Schemas = components["schemas"];
export type Profile = Schemas["Profile"];

export const api = createApiClient(window.location.origin);

const browserHeaders = { "X-GatherX-Client": "web" } as const;
const csrfCookiePrefix = "__Host-gatherx-csrf=";
const sessionLock = "gatherx:web-session";
let refreshInFlight: Promise<Profile | null> | undefined;

function readCsrf(): string | undefined {
  return document.cookie
    .split("; ")
    .find((entry) => entry.startsWith(csrfCookiePrefix))
    ?.slice(csrfCookiePrefix.length);
}

function withSessionLock<T>(work: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request(sessionLock, work) : work();
}

async function mutationHeaders() {
  if (!readCsrf()) {
    const { response } = await api.GET("/api/v1/auth/csrf", { headers: browserHeaders });
    if (!response.ok) throw new Error("Could not prepare a secure browser session.");
  }
  const csrf = readCsrf();
  if (!csrf) throw new Error("Open GatherX on localhost or HTTPS and enable cookies.");
  return { ...browserHeaders, "X-CSRF-Token": csrf };
}

/** Runs a state-changing request under the session lock with the CSRF headers. */
export function browserMutation<T>(
  send: (headers: Record<string, string>) => Promise<T>,
): Promise<T> {
  return withSessionLock(async () => send(await mutationHeaders()));
}

/** The signed-in profile, or null when the access cookie is missing or expired. */
export async function getProfile(): Promise<Profile | null> {
  const { data, response } = await api.GET("/api/v1/users/me");
  if (response.status === 401) return null;
  if (!data) throw new Error("Could not load your account. Try again.");
  return data;
}

/** Loads the profile, refreshing the session once if needed. Concurrent callers share one run. */
export function restoreSession(): Promise<Profile | null> {
  if (!refreshInFlight) {
    refreshInFlight = withSessionLock(async () => {
      const profile = await getProfile();
      if (profile || !readCsrf()) return profile;
      // Without cross-tab locking, a second rotation can revoke the entire session.
      if (!navigator.locks) return null;
      const { response } = await api.POST("/api/v1/auth/refresh", {
        headers: await mutationHeaders(),
      });
      if (response.status === 401) return null;
      if (response.status !== 204) throw new Error("Could not refresh your session. Try again.");
      return getProfile();
    }).finally(() => {
      refreshInFlight = undefined;
    });
  }
  return refreshInFlight;
}
