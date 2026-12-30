import type { RealtimeEvent } from "../../lib/schemas";
import type { QueryClient } from "@tanstack/react-query";
import { isCurrentAccount } from "../auth/session-cache";
import { getSocketTicket } from "./api";

type UpdateKind = RealtimeEvent["event_type"];

/** `payload` is what the server sent, unchecked: a listener that reads it must check its shape. */
type Update = { type: "resumed" } | { type: UpdateKind; activityId: string; payload: unknown };

type Listener = (event: Update) => void;

const activityEvents = new Set<string>([
  "activity.updated",
  "activity.cancelled",
  "activity.access_changed",
  "rsvp.updated",
  "chat.message_created",
  "chat.poll_updated",
  "notification.created",
]);

function parse(text: string) {
  try {
    const data: unknown = JSON.parse(text);
    return typeof data === "object" && data !== null ? data : null;
  } catch {
    return null;
  }
}

class Connection {
  readonly listeners = new Set<Listener>();
  readonly account: string;
  private seen = new Set<string>();
  private closed = false;
  private attempts = 0;
  private retry?: number;
  private heartbeat?: number;
  private pongDeadline?: number;
  private current?: WebSocket;
  private client: QueryClient;

  constructor(client: QueryClient, account: string) {
    this.client = client;
    this.account = account;
    void this.connect();
  }

  close() {
    this.closed = true;
    window.clearTimeout(this.retry);
    this.stopHeartbeat();
    this.current?.close();
    this.current = undefined;
    this.listeners.clear();
    this.seen.clear();
  }

  private active() {
    return !this.closed && isCurrentAccount(this.client, this.account);
  }

  private stopHeartbeat() {
    window.clearInterval(this.heartbeat);
    window.clearTimeout(this.pongDeadline);
  }

  private emit(event: Update) {
    for (const listener of this.listeners) listener(event);
  }

  private reconnect() {
    if (!this.active()) return;
    const delay = Math.min(30_000, 1_000 * 2 ** Math.min(this.attempts++, 5));
    this.retry = window.setTimeout(
      () => void this.connect(),
      Math.min(30_000, delay + Math.floor(Math.random() * delay * 0.25)),
    );
  }

  private async connect() {
    if (!this.active()) return;
    let socket: WebSocket;
    try {
      const ticket = await getSocketTicket(this.client, this.account);
      if (!this.active()) return;
      if (!ticket) {
        this.reconnect();
        return;
      }
      const url = new URL("/ws/me", window.location.origin);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.searchParams.set("ticket", ticket);
      socket = new WebSocket(url);
      this.current = socket;
    } catch {
      this.reconnect();
      return;
    }

    socket.onopen = () => {
      if (!this.active() || this.current !== socket) {
        socket.close();
        return;
      }
      this.attempts = 0;
      this.emit({ type: "resumed" });
      this.heartbeat = window.setInterval(() => {
        if (!this.active()) {
          this.close();
          return;
        }
        if (socket.readyState !== WebSocket.OPEN) return;
        socket.send("ping");
        this.pongDeadline = window.setTimeout(() => socket.close(), 8_000);
      }, 20_000);
    };

    socket.onmessage = ({ data }) => {
      if (!this.active() || this.current !== socket || typeof data !== "string") return;
      const event = parse(data);
      if (!event) return;
      if ("type" in event && event.type === "pong") {
        window.clearTimeout(this.pongDeadline);
        return;
      }
      if (
        !("event_version" in event) ||
        event.event_version !== 1 ||
        !("event_id" in event) ||
        typeof event.event_id !== "string" ||
        !("activity_id" in event) ||
        typeof event.activity_id !== "string" ||
        !("event_type" in event) ||
        typeof event.event_type !== "string" ||
        !activityEvents.has(event.event_type) ||
        this.seen.has(event.event_id)
      )
        return;
      this.seen.add(event.event_id);
      if (this.seen.size > 256) {
        const oldest = this.seen.values().next().value;
        if (oldest !== undefined) this.seen.delete(oldest);
      }
      this.emit({
        type: event.event_type as UpdateKind,
        activityId: event.activity_id,
        payload: "payload" in event ? event.payload : undefined,
      });
    };

    socket.onerror = () => socket.close();
    socket.onclose = () => {
      if (this.current !== socket) return;
      this.current = undefined;
      this.stopHeartbeat();
      this.reconnect();
    };
  }
}

let connection: Connection | undefined;

export function subscribeRealtime(client: QueryClient, account: string, listener: Listener) {
  if (connection?.account !== account) {
    connection?.close();
    connection = new Connection(client, account);
  }
  const subscribed = connection;
  subscribed.listeners.add(listener);
  return () => {
    subscribed.listeners.delete(listener);
    if (!subscribed.listeners.size && connection === subscribed) {
      subscribed.close();
      connection = undefined;
    }
  };
}
