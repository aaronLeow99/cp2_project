// Phone push (A1.21, docs/plans/a1.md section 4): which account this phone is registered for, and that it never gets
// the push of another one. No React Native APIs, so tests/mobile/push.test.mjs can run it; registration.ts has the
// phone and the server.
//
// The number Expo gives a phone (its token) belongs to the installed app, not to an account, and the server keeps
// sending to it until it hears otherwise. So the phone remembers for whom its number may be live, and turns the number
// off before anyone else is registered: also after a sign-out without a network, or an app that was closed meanwhile.
import { AppError } from "../../lib/errors";

export type Permission = { granted: boolean; canAskAgain: boolean };
export type Registration = { userId: string; deviceId: string };
/** `live`: whose push this phone may still get; "" when it must be turned off for everyone. `asked`: our own question was shown. */
export type PhoneMemory = { live?: string; asked?: boolean };

/** `failed` can be tried again at once; `taken` is another account's until the server lets go of it. */
export type PushStatus = "unknown" | "on" | "blocked" | "failed" | "taken";

export type PushParts = {
  phone: {
    permission: () => Promise<Permission>;
    ask: () => Promise<Permission>;
    /** Expo's number for this phone. It can be the same one for every account. */
    token: () => Promise<string>;
    /** Ends the number: nothing sent to it arrives any more, also after the app starts again. */
    turnOff: () => Promise<void>;
  };
  server: {
    register: (token: string) => Promise<{ id: string } | "taken">;
    revoke: (deviceId: string) => Promise<void>;
  };
  memory: { read: () => Promise<PhoneMemory>; write: (memory: PhoneMemory) => Promise<void> };
  registration: { read: () => Promise<Registration | null>; write: (saved: Registration) => Promise<void>; clear: () => Promise<void> };
  report: (status: PushStatus, canAskAgain?: boolean) => void;
  now?: () => number;
};

/** A registration is confirmed again after this time, when the app comes back to the screen. */
const CONFIRM_AGAIN = 24 * 3_600_000;
/** Signing out does not wait longer than this for push. */
const SIGN_OUT_LIMIT = 10_000;

export function createPush({ phone, server, memory, registration, report, now = Date.now }: PushParts) {
  let queue: Promise<unknown> = Promise.resolve();
  /** Undefined until the app knows whether someone is signed in. */
  let current: string | null | undefined;
  let status: PushStatus = "unknown";
  let confirmed = 0;

  /** One thing at a time: turning the number off for one account always ends before the next one registers. */
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const turn = queue.then(work);
    queue = turn.catch(() => undefined);
    return turn;
  }
  const remember = async (change: PhoneMemory) => memory.write({ ...(await memory.read()), ...change });
  function tell(next: PushStatus, canAskAgain?: boolean) {
    status = next;
    report(next, canAskAgain);
  }

  /** Turns the number off unless it is `owner`'s. A failure is remembered: the next turn does it first. */
  async function release(owner: string | null): Promise<void> {
    const { live } = await memory.read();
    if (live === undefined || live === owner) return;
    if (live !== "") await remember({ live: "" });
    await phone.turnOff();
    await remember({ live: undefined });
  }

  async function register(userId: string): Promise<void> {
    await release(userId);
    // Before the number exists: an app that is closed now still knows what to turn off.
    await remember({ live: userId });
    const token = await phone.token();
    if (current !== userId) return;
    const answer = await server.register(token);
    if (answer === "taken") {
      // The number works again, and the server still sends the other account's push to it.
      tell("taken");
      await release(null).catch(() => undefined);
      throw new AppError("app:push.taken");
    }
    if (current !== userId) return;
    const before = await registration.read();
    try {
      await registration.write({ userId, deviceId: answer.id });
    } catch {
      await server.revoke(answer.id).catch(() => undefined);
      throw new AppError("notifications:push.saveFailed");
    }
    if (before?.userId === userId && before.deviceId !== answer.id) await server.revoke(before.deviceId).catch(() => undefined);
    confirmed = now();
    tell("on");
  }

  /** Registers when Android allows it. Never asks the person anything. */
  async function bringInLine(userId: string | null): Promise<void> {
    if (current !== userId) return;
    try {
      await release(userId);
      if (userId === null) return;
      const { granted, canAskAgain } = await phone.permission();
      if (!granted) return tell("blocked", canAskAgain);
      await register(userId);
    } catch {
      if (current === userId && status !== "taken") tell("failed");
    }
  }

  return {
    /**
     * Who is signed in now: at the start of the app, after signing in, and as null after a sign-out, a lost login or a
     * deleted account. Nothing waits for it, so push never holds up signing in.
     */
    follow(userId: string | null): Promise<void> {
      if (current !== userId) tell("unknown");
      current = userId;
      return inTurn(() => bringInLine(userId));
    },
    /** The app is on the screen again, or the connection is back: what is missing or old is done now. */
    async wake(): Promise<void> {
      const userId = current;
      if (userId === undefined) return;
      await inTurn(async () => {
        if (current !== userId) return;
        // Asked for again only by the person or the next start: every try makes the number work for a moment.
        if (status === "taken") return release(userId).catch(() => undefined);
        const fresh = status === "on" && now() - confirmed < CONFIRM_AGAIN;
        if (fresh && (await phone.permission().catch(() => null))?.granted) return;
        await bringInLine(userId);
      });
    },
    /** The person asked for push: shows Android's question if it still may be shown. False when it was refused. */
    turnOn(userId: string): Promise<boolean> {
      return inTurn(async () => {
        const { granted, canAskAgain } = await phone.ask();
        if (!granted) {
          tell("blocked", canAskAgain);
          return false;
        }
        try {
          await register(userId);
        } catch (cause) {
          if (status !== "taken") tell("failed");
          throw cause;
        }
        return true;
      });
    },
    /** True once per phone: then our own question is shown, before Android's. */
    mayOffer(): Promise<boolean> {
      return inTurn(async () => {
        if (!current || (await memory.read()).asked) return false;
        const { granted, canAskAgain } = await phone.permission();
        if (granted || !canAskAgain) return false;
        await remember({ asked: true });
        return true;
      });
    },
    /**
     * Before the login ends: the server stops sending to this phone. False when it could not be told. The number is
     * turned off as soon as nobody is signed in (`follow(null)`), so the person does not wait for that.
     */
    signOut(userId: string): Promise<boolean> {
      current = null;
      const told = inTurn(async () => {
        const saved = await registration.read();
        if (saved?.userId !== userId) return true;
        await server.revoke(saved.deviceId);
        await registration.clear();
        return true;
      }).catch(() => false);
      return within(told, SIGN_OUT_LIMIT, () => false);
    },
    /** False while it is known that nobody is signed in: a push that still arrives then is not shown. */
    maybeSignedIn: () => current !== null,
  };
}

/** `work`, or what `late` says when it takes longer than `limit` ms. The work itself goes on. */
export function within<T>(work: Promise<T>, limit: number, late: () => T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limited = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, limit);
  }).then(late);
  return Promise.race([work, limited]).finally(() => clearTimeout(timer));
}

/** The one thing a push says about where it leads (ADR 0022 addendum). Anything else only opens the app. */
export function opensNotifications(data: unknown): boolean {
  return typeof data === "object" && data !== null && "open" in data && data.open === "notifications";
}
