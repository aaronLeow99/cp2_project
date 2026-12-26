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

export function createMobileSession(storage: SessionStorage, transport: SessionTransport, onLost: () => void = () => undefined) {
  let queue = Promise.resolve();
  let restoreInFlight: Promise<Profile | null> | undefined;
  let sessionVersion = 0;

  function serialize<T>(work: () => Promise<T>): Promise<T> {
    const operation = queue.then(work);
    queue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  /**
   * Ends a login the server no longer accepts: the app hears it at once, and the saved tokens go. A
   * sign-out or a new sign-in since `version` was read has settled it already.
   */
  function end(version: number): void {
    if (version !== sessionVersion) return;
    sessionVersion++;
    void serialize(storage.clear).catch(() => undefined);
    onLost();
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
        const version = sessionVersion;
        const saved = await storage.read();
        if (!saved) return null;
        const profile = await transport.profile(saved.accessToken);
        // Ended while the server was asked: nobody is signed in any more.
        if (sessionVersion !== version) return null;
        if (profile) return profile;
        const refreshed = await transport.refresh(saved.refreshToken);
        if (!refreshed) {
          await storage.clear();
          return null;
        }
        const accepted = await accept(refreshed);
        return sessionVersion === version ? accepted : null;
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
    const required = () => {
      end(version);
      return new SessionRequired();
    };
    if (!saved) throw required();
    let result = await send(saved);
    if (sessionVersion !== version) throw new SessionRequired();
    if (result.response.status !== 401) return result;

    if (!await restore()) throw required();
    const current = await serialize(storage.read);
    if (!current || sessionVersion !== version) throw required();
    if (current.accessToken !== saved.accessToken) result = await send(current);
    if (sessionVersion !== version || result.response.status === 401) throw required();
    return result;
  }

  function withAccessToken<T extends { response: Response }>(send: (token: string) => Promise<T>): Promise<T> {
    return withSession(({ accessToken }) => send(accessToken));
  }

  /**
   * Sends the request that deletes the account. With it the server ends every login of the account and closes
   * the live connection, perhaps before its answer is here: then the login is already gone, and the answer
   * counts all the same. After a success the phone keeps no tokens and no push registration.
   */
  async function deleteAccount<T extends { response: Response }>(send: (token: string) => Promise<T>): Promise<T> {
    const version = sessionVersion;
    let answer: T | undefined;
    const result = await withAccessToken(async (token) => (answer = await send(token))).catch((cause: unknown) => {
      if (answer?.response.ok) return answer;
      throw cause;
    });
    if (result.response.ok && sessionVersion === version) {
      sessionVersion++;
      // Tokens that could not be removed open nothing any more.
      await serialize(storage.clear).catch(() => undefined);
    }
    return result;
  }

  /** Changes with every sign-in, sign-out, lost login and deleted account. */
  const version = () => sessionVersion;

  return { restore, signIn, signOut, withSession, withAccessToken, deleteAccount, version, end };
}
