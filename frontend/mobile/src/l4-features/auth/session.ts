import * as SecureStore from "expo-secure-store";
import { AppError } from "../../lib/errors";
import { createMobileSession, type SessionStorage, type StoredSession } from "./controller";
import { createMobileTransport } from "./transport";

const sessionKey = "gatherx.session";
export const pushRegistrationKey = "gatherx.device-token";

function isStoredSession(value: unknown): value is StoredSession {
  return typeof value === "object" && value !== null
    && "accessToken" in value && typeof value.accessToken === "string" && value.accessToken !== ""
    && "refreshToken" in value && typeof value.refreshToken === "string" && value.refreshToken !== "";
}

const storage: SessionStorage = {
  async read() {
    const encoded = await SecureStore.getItemAsync(sessionKey);
    if (encoded === null) return null;
    let data: unknown;
    try {
      data = JSON.parse(encoded);
    } catch {
      // An incomplete value cannot be restored.
    }
    if (isStoredSession(data)) return data;
    await storage.clear();
    return null;
  },
  write(tokens) {
    return SecureStore.setItemAsync(sessionKey, JSON.stringify(tokens));
  },
  async clear() {
    await Promise.all([
      SecureStore.deleteItemAsync(sessionKey),
      SecureStore.deleteItemAsync(pushRegistrationKey),
    ]);
  },
};

export const apiUrl = process.env.EXPO_PUBLIC_API_URL || "http://127.0.0.1:8000";
const transport = createMobileTransport(apiUrl);

function requireSecureApi() {
  if (!__DEV__ && new URL(apiUrl).protocol !== "https:") {
    throw new AppError("errors:session.insecureApi");
  }
}

let onLost: (() => void) | undefined;

/** Calls `listener` when the server no longer accepts this login (INV-30). The app's root listens. */
export function onSessionLost(listener: () => void): () => void {
  onLost = listener;
  return () => {
    if (onLost === listener) onLost = undefined;
  };
}

const session = createMobileSession(storage, {
  async profile(token) { requireSecureApi(); return transport.profile(token); },
  async signIn(data) { requireSecureApi(); return transport.signIn(data); },
  async refresh(token) { requireSecureApi(); return transport.refresh(token); },
  async signOut(token) { requireSecureApi(); await transport.signOut(token); },
}, () => onLost?.());

export const mobileSession = {
  ...session,
  withAccessToken<T extends { response: Response }>(send: (token: string) => Promise<T>) {
    requireSecureApi();
    return session.withAccessToken(send);
  },
  /** For the socket ticket only, which needs the refresh token too (docs/api/websocket.md). */
  withSession<T extends { response: Response }>(send: (tokens: StoredSession) => Promise<T>) {
    requireSecureApi();
    return session.withSession(send);
  },
  async register(data: Parameters<typeof transport.register>[0]) {
    requireSecureApi();
    await transport.register(data);
  },
};
