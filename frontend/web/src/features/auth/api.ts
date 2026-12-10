import { api, browserMutation, getProfile, type Profile, type Schemas } from "../../lib/api";

export { restoreSession, type Profile } from "../../lib/api";

type Credentials = Schemas["Credentials"];
type Registration = Schemas["Registration"];

export function signIn(data: Credentials): Promise<Profile> {
  return browserMutation(async (headers) => {
    const { response } = await api.POST("/api/v1/auth/login", { body: data, headers });
    if (response.status === 401) throw new Error("Check your email and password and try again.");
    if (response.status === 429) throw new Error("Too many attempts. Wait a minute and try again.");
    if (response.status !== 204) throw new Error("Could not sign you in. Try again.");
    const profile = await getProfile();
    if (!profile) throw new Error("The browser did not keep the session cookie.");
    return profile;
  });
}

export function register(data: Registration): Promise<void> {
  return browserMutation(async (headers) => {
    const { response } = await api.POST("/api/v1/auth/register", { body: data, headers });
    if (response.status === 422)
      throw new Error("Enter a valid email and a password of at least 12 characters.");
    if (response.status === 429) throw new Error("Too many attempts. Wait a minute and try again.");
    if (response.status !== 202) throw new Error("Could not create your account. Try again.");
  });
}

export function signOut(): Promise<void> {
  return browserMutation(async (headers) => {
    const { response } = await api.POST("/api/v1/auth/logout", { headers });
    if (response.status !== 204) throw new Error("Could not sign you out. Try again.");
  });
}
