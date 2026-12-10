import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  browserMutation,
  getProfile,
  restoreSession,
  type Profile,
  type Schemas,
} from "../../lib/api";
import { AppError } from "../../lib/errors";

export { restoreSession, type Profile } from "../../lib/api";

/** The signed-in profile, shared by the guards, the shell and the sign-in page. */
export const sessionKeys = { session: ["auth", "session"] as const };

/** The signed-in profile, or null when signed out (refreshes the session once if needed). */
export function useSession() {
  return useQuery({
    queryKey: sessionKeys.session,
    queryFn: () => restoreSession(),
    staleTime: 60_000,
  });
}

/** Signs out, marks the session signed out (guards then redirect) and drops all other data. */
export function useSignOut() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: signOut,
    onSuccess: () => {
      // Update the session in place: clear() would detach the guards still watching it.
      client.setQueryData(sessionKeys.session, null);
      client.removeQueries({ predicate: (query) => query.queryKey[0] !== sessionKeys.session[0] });
    },
  });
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
