// View and click events for "Picked for you" cards, after the web's
// frontend/web/src/features/recommend/hooks/useImpressions.ts (system_design 11.2, A1.03). The
// events feed RQ1, so the rules are the web's exactly; tests/mobile/impressions.test.mjs runs the
// web test file's cases against this file and checks the event types, fields and de-duplication.
//
// - View: the card stays at least 50 % visible for 1 s without a break while the app is in the
//   foreground. Leaving the viewport or the foreground resets the timer. One view per impression
//   per app start (the web counts per page load).
// - Click: recorded on every tap of the card, never counted as a view, and sent at once.
// - Sending: one queue, flushed every 5 s or at 20 events, at most 50 events per request. A click,
//   going to the background and leaving For You flush at once. A failed batch is retried on later
//   flushes, up to 3 attempts; a batch the server rejects (422) is dropped.
import type { components } from "@gatherx/api-client";

export type RecommendationEvent = components["schemas"]["RecommendationEvent"];

export const VIEW_MS = 1_000;
export const FLUSH_MS = 5_000;
export const FLUSH_AT = 20;
export const BATCH_MAX = 50;
export const MAX_ATTEMPTS = 3;

/** `keepalive` mirrors the web's signature; a phone request outlives the screen anyway. */
export type SendEvents = (events: RecommendationEvent[], keepalive?: boolean) => Promise<"accepted" | "rejected">;

interface Queued {
  event: RecommendationEvent;
  attempts: number;
}

/** Impressions already counted as viewed since the app started. */
const viewed = new Set<string>();

/** Forgets the counted views; for tests. */
export function resetViewed(): void {
  viewed.clear();
}

export class EventQueue {
  private pending: Queued[] = [];
  private sending = false;
  private readonly send: SendEvents;

  constructor(send: SendEvents) {
    this.send = send;
  }

  get size(): number {
    return this.pending.length;
  }

  add(event: RecommendationEvent): void {
    this.pending.push({ event, attempts: 0 });
    if (this.pending.length >= FLUSH_AT) void this.flush();
  }

  /**
   * Sends what is queued. With `urgent` every batch goes out at once without waiting (the screen
   * may be going away); otherwise one batch at a time, and only one flush runs.
   */
  async flush(urgent = false): Promise<void> {
    if (urgent) {
      while (this.pending.length > 0) void this.sendBatch(this.take(), true);
      return;
    }
    if (this.sending) return;
    this.sending = true;
    try {
      while (this.pending.length > 0) {
        if (!(await this.sendBatch(this.take(), false))) break;
      }
    } finally {
      this.sending = false;
    }
  }

  private take(): Queued[] {
    return this.pending.splice(0, BATCH_MAX);
  }

  /** False when the batch failed and was put back for a later flush. */
  private async sendBatch(batch: Queued[], urgent: boolean): Promise<boolean> {
    try {
      await this.send(
        batch.map((item) => item.event),
        urgent,
      );
      return true; // accepted, or rejected as a whole and dropped
    } catch {
      const retry = batch
        .map((item) => ({ ...item, attempts: item.attempts + 1 }))
        .filter((item) => item.attempts < MAX_ATTEMPTS);
      this.pending.unshift(...retry);
      return false;
    }
  }
}

function now(): string {
  return new Date().toISOString();
}

/**
 * Times the views and queues the events; one per For You mount. The screen tells it which cards are
 * at least half visible (`setVisible`, from the list's viewability callback) and whether the app is
 * in the foreground (`setForeground`, from AppState).
 */
export class ImpressionTracker {
  readonly queue: EventQueue;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly inView = new Set<string>(); // at least half visible now
  private foreground = true;
  private interval: ReturnType<typeof setInterval> | null = null;

  constructor(send: SendEvents) {
    this.queue = new EventQueue(send);
  }

  /** A card is now at least half visible (true) or no longer is (false). */
  setVisible(impressionId: string, visible: boolean): void {
    if (visible) {
      this.inView.add(impressionId);
      this.startTimer(impressionId);
    } else {
      this.leave(impressionId);
    }
  }

  /** The app came to the foreground (true) or went to the background (false). */
  setForeground(foreground: boolean): void {
    this.foreground = foreground;
    if (foreground) {
      for (const id of this.inView) this.startTimer(id);
    } else {
      this.stopTimers();
      void this.queue.flush(true);
    }
  }

  /** Records a click and sends it at once: the tap usually navigates away. */
  click(impressionId: string): void {
    this.queue.add({ impression_id: impressionId, type: "click", occurred_at: now() });
    void this.queue.flush(true);
  }

  /** Starts the 5 s flush; returns the cleanup, which flushes what is left. */
  start(): () => void {
    this.interval = setInterval(() => {
      if (this.queue.size > 0) void this.queue.flush();
    }, FLUSH_MS);
    return () => {
      if (this.interval !== null) clearInterval(this.interval);
      this.interval = null;
      this.stopTimers();
      this.inView.clear();
      void this.queue.flush(true);
    };
  }

  private leave(id: string): void {
    this.inView.delete(id);
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
  }

  private startTimer(id: string): void {
    if (viewed.has(id) || this.timers.has(id) || !this.foreground) return;
    this.timers.set(
      id,
      setTimeout(() => {
        this.timers.delete(id);
        if (viewed.has(id)) return;
        viewed.add(id);
        this.queue.add({ impression_id: id, type: "view", occurred_at: now() });
      }, VIEW_MS),
    );
  }

  private stopTimers(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }
}
