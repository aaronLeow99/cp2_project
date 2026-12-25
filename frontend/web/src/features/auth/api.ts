import { clearInvites } from "../invites/storage";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import {
  api,
  browserMutation,
  getProfile,
  restoreSession,
  type Profile,
  type Schemas,
} from "../../lib/api";
import { resetDisplay } from "../../lib/display";
import { AppError } from "../../lib/errors";
import { clearAllDrafts } from "../create/draft-keys";
import { clearPrivateQueries, sessionKeys, setBrowserSession } from "./session-cache";
export { sessionKeys } from "./session-cache";

export { restoreSession, type Profile } from "../../lib/api";

/** The signed-in profile, shared by the guards, the shell and the sign-in page. */

export function sessionOptions(client: QueryClient) {
  return queryOptions({
    queryKey: sessionKeys.session,
    queryFn: async ({ signal }) => {
      const profile = await restoreSession();
      const previous = client.getQueryData<Profile | null>(sessionKeys.session);
      if (!signal.aborted && previous?.id !== profile?.id) {
        if (previous) clearInvites();
        clearPrivateQueries(client);
      }
      return profile;
    },
    staleTime: 60_000,
  });
}

/** The signed-in profile, or null when signed out (refreshes the session once if needed). */
export function useSession(enabled = true) {
  return useQuery({ ...sessionOptions(useQueryClient()), enabled });
}

/**
 * After the login has ended: marks the session signed out (guards then redirect) and drops all other
 * data. The sign-in page goes back to the OS theme and the browser language (owner, T-W1.07), and
 * the create drafts kept on this device are removed (owner, 2026-12-17).
 */
export function forgetSession(client: QueryClient) {
  setBrowserSession(client, null);
  resetDisplay();
  clearAllDrafts();
}

export function useSignOut() {
  const client = useQueryClient();
  return useMutation({ mutationFn: signOut, onSuccess: () => forgetSession(client) });
}

type Credentials = Schemas["Credentials"];
type Registration = Schemas["Registration"];

export function signIn(data: Credentials): Promise<Profile> {
  return browserMutation(async (headers) => {
    const { response } = await api.POST("/api/v1/auth/login", { body: data, headers });
    if (response.status === 401) throw new AppError("errors:auth.badCredentials");
    if (response.status === 429) throw new AppError("errors:auth.tooManyAttempts");
    if (response.status !== 204) throw new AppError("errors:auth.signInFailed");
    const profile = await getProfile();
    if (!profile) throw new AppError("errors:auth.cookieNotKept");
    return profile;
  });
}

export function register(data: Registration): Promise<void> {
  return browserMutation(async (headers) => {
    const { response } = await api.POST("/api/v1/auth/register", { body: data, headers });
    if (response.status === 422) throw new AppError("errors:auth.registerInvalid");
    if (response.status === 429) throw new AppError("errors:auth.tooManyAttempts");
    if (response.status !== 202) throw new AppError("errors:auth.registerFailed");
  });
}

export function signOut(): Promise<void> {
  return browserMutation(async (headers) => {
    const { response } = await api.POST("/api/v1/auth/logout", { headers });
    if (response.status !== 204) throw new AppError("errors:auth.signOutFailed");
  });
}

/** Answers the same whether or not the address has an account (the backend never says). */
function requestEmail(
  path: "/api/v1/auth/resend-verification" | "/api/v1/auth/forgot-password",
  email: string,
): Promise<void> {
  return browserMutation(async (headers) => {
    const { response } = await api.POST(path, { body: { email }, headers });
    if (response.status === 422) throw new AppError("errors:auth.emailInvalid");
    if (response.status === 429) throw new AppError("errors:auth.tooManyEmails");
    if (response.status !== 202) throw new AppError("errors:auth.requestFailed");
  });
}

export function resendVerification(email: string): Promise<void> {
  return requestEmail("/api/v1/auth/resend-verification", email);
}

export function forgotPassword(email: string): Promise<void> {
  return requestEmail("/api/v1/auth/forgot-password", email);
}

/** Uses a verification link once. A 422 means the link is invalid, expired or used. */
export function verifyEmail(token: string): Promise<void> {
  return browserMutation(async (headers) => {
    const { response } = await api.POST("/api/v1/auth/verify-email", {
      body: { token },
      headers,
    });
    if (response.status === 422) throw new AppError("errors:auth.linkUnusable");
    if (response.status !== 204) throw new AppError("errors:auth.requestFailed");
  });
}

/**
 * Uses a reset link once; the backend signs the account out everywhere. The password already
 * passed the same rule in the form, so a 422 means the link is invalid, expired or used.
 */
export function resetPassword(token: string, password: string): Promise<void> {
  return browserMutation(async (headers) => {
    const { response } = await api.POST("/api/v1/auth/reset-password", {
      body: { token, password },
      headers,
    });
    if (response.status === 422) throw new AppError("errors:auth.linkUnusable");
    if (response.status !== 204) throw new AppError("errors:auth.requestFailed");
  });
}
