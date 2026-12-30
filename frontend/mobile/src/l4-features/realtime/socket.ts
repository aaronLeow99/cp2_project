// The signed-in app's one socket, /ws/me (docs/api/websocket.md), after the web's
// features/realtime/socket.ts: a new single-use ticket for every connection, a ping every 20 s with
// an 8 s answer deadline, and reconnects with backoff and jitter. An event only says that something
// changed; screens read it again through REST, and after every connection too ("resumed"). When the
// server says that the login has ended, it stops for good (INV-30).
// No React Native APIs, so tests/mobile/realtime.test.mjs can run it with a fake socket.

import { SessionRequired } from "../../lib/errors";

const KINDS = [
  "activity.updated",
  "activity.cancelled",
  "activity.access_changed",
  "rsvp.updated",
  "chat.message_created",
  "chat.poll_updated",
  "notification.created",
] as const;

export type RealtimeKind = (typeof KINDS)[number];

/** `payload` is what the server sent, unchecked: a listener that reads it must check its shape. */
export type RealtimeUpdate = { type: "resumed" } | { type: RealtimeKind; activityId: string; payload: unknown };
export type RealtimeListener = (event: RealtimeUpdate) => void;

/**
 * Whether the viewer may now see less of the activity, such as its address (INV-20). The host of a
 * cancelled activity still sees all of it.
 */
export const mayHideDetails = (type: RealtimeUpdate["type"], host: boolean): boolean =>
  type === "activity.access_changed" || (type === "activity.cancelled" && !host);

/** The parts of a WebSocket this file uses. */
export type Socket = {
  onopen: (() => void) | null;
  onmessage: ((event: { data?: unknown }) => void) | null;
  onerror: (() => void) | null;
  onclose: ((event?: { code?: number }) => void) | null;
  send(data: string): void;
  close(): void;
};

export type RealtimeOptions = {
  /** A new single-use ticket, or null when none can be had now (offline, or the server refused). */
  ticket: () => Promise<string | null>;
  open: (ticket: string) => Socket;
  /** The server closed the socket because the login behind it has ended. */
  ended: () => void;
};

const PING_MS = 20_000;
const PONG_MS = 8_000;
const MAX_DELAY_MS = 30_000;
const SEEN = 256;
/** Sent only after a successful handshake: the login was revoked or has run out. */
const LOGIN_ENDED = 1008;

/** One server event as an update, or null when it is not one this app knows. */
function readUpdate(text: string): { id: string; update: RealtimeUpdate } | "pong" | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const { type, event_version, event_id, event_type, activity_id, payload } = data as Record<string, unknown>;
  if (type === "pong") return "pong";
  const kind = KINDS.find((known) => known === event_type);
  if (event_version !== 1 || typeof event_id !== "string" || typeof activity_id !== "string" || !kind) return null;
  return { id: event_id, update: { type: kind, activityId: activity_id, payload } };
}

/**
 * The connection exists while someone listens and the app is in the foreground: Android stops the
 * timers of a backgrounded app, so a socket kept there would only look alive.
 */
export class Realtime {
  private readonly options: RealtimeOptions;
  private readonly listeners = new Set<RealtimeListener>();
  private readonly seen = new Set<string>();
  private foreground = true;
  private attempts = 0;
  /** Changes with every start and stop, so a late ticket or socket of an earlier one is dropped. */
  private run = 0;
  private running = false;
  private socket: Socket | null = null;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private pongDeadline: ReturnType<typeof setTimeout> | undefined;

  constructor(options: RealtimeOptions) {
    this.options = options;
  }

  subscribe(listener: RealtimeListener): () => void {
    this.listeners.add(listener);
    this.update();
    return () => {
      this.listeners.delete(listener);
      this.update();
    };
  }

  setForeground(active: boolean): void {
    this.foreground = active;
    this.update();
  }

  /** Ends the wait before the next attempt, when the server is known to answer again. */
  retryNow(): void {
    if (this.retry === undefined) return;
    this.stopWaiting();
    this.attempts = 0;
    void this.connect(this.run);
  }

  private stopWaiting(): void {
    clearTimeout(this.retry);
    this.retry = undefined;
  }

  private update(): void {
    const wanted = this.foreground && this.listeners.size > 0;
    if (wanted === this.running) return;
    this.running = wanted;
    this.run++;
    if (wanted) {
      this.attempts = 0;
      void this.connect(this.run);
      return;
    }
    this.stopWaiting();
    this.drop();
    if (this.listeners.size === 0) this.seen.clear();
  }

  /** Lets go of the socket; its own later events are ignored. */
  private drop(): void {
    clearInterval(this.heartbeat);
    clearTimeout(this.pongDeadline);
    const socket = this.socket;
    this.socket = null;
    socket?.close();
  }

  private later(run: number): void {
    if (run !== this.run) return;
    const delay = Math.min(MAX_DELAY_MS, 1_000 * 2 ** Math.min(this.attempts++, 5));
    const jitter = Math.floor(Math.random() * delay * 0.25);
    this.retry = setTimeout(() => {
      this.retry = undefined;
      void this.connect(run);
    }, Math.min(MAX_DELAY_MS, delay + jitter));
  }

  private emit(event: RealtimeUpdate): void {
    for (const listener of [...this.listeners]) listener(event);
  }

  private async connect(run: number): Promise<void> {
    let ticket: string | null = null;
    try {
      ticket = await this.options.ticket();
    } catch (cause) {
      // The session itself reports a lost login. Anything else: the next attempt asks again.
      if (cause instanceof SessionRequired) return;
    }
    if (run !== this.run) return;
    if (ticket === null) return this.later(run);
    let socket: Socket;
    try {
      socket = this.options.open(ticket);
    } catch {
      return this.later(run);
    }
    this.socket = socket;
    const current = () => this.socket === socket;
    const lost = () => {
      if (!current()) return;
      this.drop();
      this.later(run);
    };
    socket.onopen = () => {
      if (!current()) return;
      this.attempts = 0;
      this.heartbeat = setInterval(() => {
        clearTimeout(this.pongDeadline);
        this.pongDeadline = setTimeout(lost, PONG_MS);
        socket.send("ping");
      }, PING_MS);
      this.emit({ type: "resumed" });
    };
    socket.onmessage = ({ data }) => {
      if (!current() || typeof data !== "string") return;
      const event = readUpdate(data);
      if (event === null) return;
      if (event === "pong") return clearTimeout(this.pongDeadline);
      if (this.seen.has(event.id)) return;
      this.seen.add(event.id);
      if (this.seen.size > SEEN) this.seen.delete(this.seen.values().next().value as string);
      this.emit(event.update);
    };
    socket.onerror = lost;
    socket.onclose = (event) => {
      if (!current() || event?.code !== LOGIN_ENDED) return lost();
      this.drop();
      this.options.ended();
    };
  }
}
