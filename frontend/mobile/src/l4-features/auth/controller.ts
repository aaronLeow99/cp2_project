import type { components } from "@gatherx/api-client";
import { AppError } from "@gatherx/i18n/keys";
import { SessionRequired } from "../../lib/errors";

export type Profile = components["schemas"]["Profile"];
export type Credentials = components["schemas"]["Credentials"];
export type Registration = components["schemas"]["Registration"];

export type StoredSession = {
  accessToken: string;
  refreshToken: string;
};

export type SessionStorage = {
  read(): Promise<StoredSession | null>;
  write(session: StoredSession): Promise<void>;
  clear(): Promise<void>;
};

export type SessionTransport = {
  profile(accessToken: string): Promise<Profile | null>;
  signIn(data: Credentials): Promise<StoredSession>;
  refresh(refreshToken: string): Promise<StoredSession | null>;
  signOut(refreshToken: string): Promise<void>;
};

export function createMobileSession(storage: SessionStorage, transport: SessionTransport) {
  let queue = Promise.resolve();
  let restoreInFlight: Promise<Profile | null> | undefined;
  let sessionVersion = 0;

  function serialize<T>(work: () => Promise<T>): Promise<T> {
    const operation = queue.then(work);
    queue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  async function accept(tokens: StoredSession): Promise<Profile | null> {
    try {
      await storage.write(tokens);
    } catch {
      await Promise.allSettled([storage.clear(), transport.signOut(tokens.refreshToken)]);
      throw new AppError("errors:session.saveFailed");
    }
    const profile = await transport.profile(tokens.accessToken);
    if (!profile) {
      await storage.clear();
      await transport.signOut(tokens.refreshToken).catch(() => undefined);
    }
    return profile;
  }

  function restore(): Promise<Profile | null> {
    if (!restoreInFlight) {
      restoreInFlight = serialize(async () => {
        const saved = await storage.read();
        if (!saved) return null;
        const profile = await transport.profile(saved.accessToken);
        if (profile) return profile;
        const refreshed = await transport.refresh(saved.refreshToken);
        if (!refreshed) {
          await storage.clear();
          return null;
        }
        return accept(refreshed);
      }).finally(() => { restoreInFlight = undefined; });
    }
    return restoreInFlight;
  }

  function signIn(credentials: Credentials): Promise<Profile> {
    return serialize(async () => {
      const tokens = await transport.signIn(credentials);
      sessionVersion++;
      const profile = await accept(tokens);
      if (!profile) throw new AppError("errors:session.startFailed");
      return profile;
    });
  }

  function signOut(): Promise<boolean> {
    return serialize(async () => {
      const saved = await storage.read();
      await storage.clear();
      sessionVersion++;
      if (!saved) return true;
      try {
        await transport.signOut(saved.refreshToken);
        return true;
      } catch {
        return false;
      }
    });
  }

  /** Runs `send` with the saved tokens, and once more with new ones after a 401. */
  async function withSession<T extends { response: Response }>(
    send: (tokens: StoredSession) => Promise<T>,
  ): Promise<T> {
    const { saved, version } = await serialize(async () => ({
      saved: await storage.read(), version: sessionVersion,
    }));
    if (!saved) throw new SessionRequired();
    let result = await send(saved);
    if (sessionVersion !== version) throw new SessionRequired();
    if (result.response.status !== 401) return result;

    if (!await restore()) throw new SessionRequired();
    const current = await serialize(storage.read);
    if (!current || sessionVersion !== version) throw new SessionRequired();
    if (current.accessToken !== saved.accessToken) result = await send(current);
    if (sessionVersion !== version || result.response.status === 401) throw new SessionRequired();
    return result;
  }

  function withAccessToken<T extends { response: Response }>(send: (token: string) => Promise<T>): Promise<T> {
    return withSession(({ accessToken }) => send(accessToken));
  }

  return { restore, signIn, signOut, withSession, withAccessToken };
}
