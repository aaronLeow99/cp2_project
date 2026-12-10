import { api, browserMutation, getProfile, type Profile, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";

export { restoreSession, type Profile } from "../../lib/api";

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
