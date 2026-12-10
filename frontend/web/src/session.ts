import { createApiClient, type components } from "@gatherx/api-client";

type Profile = components["schemas"]["Profile"];
type Credentials = components["schemas"]["Credentials"];
type Registration = components["schemas"]["Registration"];

const api = createApiClient(window.location.origin);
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

export function browserMutation<T>(
  send: (headers: Record<string, string>) => Promise<T>,
): Promise<T> {
  return withSessionLock(async () => send(await mutationHeaders()));
}

async function getProfile(): Promise<Profile | null> {
  const { data, response } = await api.GET("/api/v1/users/me");
  if (response.status === 401) return null;
  if (!data) throw new Error("Could not load your account. Try again.");
  return data;
}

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

export function signIn(data: Credentials): Promise<Profile> {
  return withSessionLock(async () => {
    const { response } = await api.POST("/api/v1/auth/login", {
      body: data,
      headers: await mutationHeaders(),
    });
    if (response.status === 401) throw new Error("Check your email and password and try again.");
    if (response.status === 429) throw new Error("Too many attempts. Wait a minute and try again.");
    if (response.status !== 204) throw new Error("Could not sign you in. Try again.");
    const profile = await getProfile();
    if (!profile) throw new Error("The browser did not keep the session cookie.");
    return profile;
  });
}

export function register(data: Registration): Promise<void> {
  return withSessionLock(async () => {
    const { response } = await api.POST("/api/v1/auth/register", {
      body: data,
      headers: await mutationHeaders(),
    });
    if (response.status === 422)
      throw new Error("Enter a valid email and a password of at least 12 characters.");
    if (response.status === 429) throw new Error("Too many attempts. Wait a minute and try again.");
    if (response.status !== 202) throw new Error("Could not create your account. Try again.");
  });
}

export function signOut(): Promise<void> {
  return withSessionLock(async () => {
    const { response } = await api.POST("/api/v1/auth/logout", {
      headers: await mutationHeaders(),
    });
    if (response.status !== 204) throw new Error("Could not sign you out. Try again.");
  });
}

export type { Profile };
