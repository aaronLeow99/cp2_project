import { useEffect, useState } from "react";
import { sendRecommendationEvents, type RecommendationEvent } from "../api";

/**
 * View and click events for "Picked for you" cards (system_design §11.2, T-W2.03).
 *
 * - View: the card stays at least 50 % visible for 1 s without a break while the page is visible.
 *   Leaving the viewport or hiding the page resets the timer. One view per impression per page
 *   load (a full reload starts over; returning to / reuses the same impressions).
 * - Click: recorded on every activation of the card link, and never counted as a view.
 * - Sending: one queue, flushed every 5 s or at 20 events, at most 50 events per request. A click,
 *   hiding the page, pagehide and leaving For You flush at once with `keepalive`. A failed batch
 *   is retried on later flushes, up to 3 attempts; a batch the server rejects (422) is dropped.
 */

export const VIEW_MS = 1_000;
export const FLUSH_MS = 5_000;
export const FLUSH_AT = 20;
export const BATCH_MAX = 50;
export const MAX_ATTEMPTS = 3;

type Send = typeof sendRecommendationEvents;
interface Queued {
  event: RecommendationEvent;
  attempts: number;
}

/** Impressions already counted as viewed in this page load. */
const viewed = new Set<string>();

export class EventQueue {
  private pending: Queued[] = [];
  private sending = false;

  constructor(private readonly send: Send) {}

  get size(): number {
    return this.pending.length;
  }

  add(event: RecommendationEvent): void {
    this.pending.push({ event, attempts: 0 });
    if (this.pending.length >= FLUSH_AT) void this.flush();
  }

  /**
   * Sends what is queued. With `keepalive` every batch goes out at once without waiting (the page
   * may be going away); otherwise one batch at a time, and only one flush runs.
   */
  async flush(keepalive = false): Promise<void> {
    if (keepalive) {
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
  private async sendBatch(batch: Queued[], keepalive: boolean): Promise<boolean> {
    try {
      await this.send(
        batch.map((item) => item.event),
        keepalive,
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

/** Watches tracked cards, times views and queues events; one per For You mount. */
export class ImpressionTracker {
  readonly queue: EventQueue;
  private observer: IntersectionObserver | null = null;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly inView = new Set<string>(); // at least half visible now
  private readonly elements = new Map<Element, string>();
  private readonly refs = new Map<string, (element: HTMLElement | null) => void>();

  constructor(send: Send) {
    this.queue = new EventQueue(send);
  }

  /** Ref callback for the element wrapping the card; stable per impression. */
  track(impressionId: string): (element: HTMLElement | null) => void {
    let ref = this.refs.get(impressionId);
    if (!ref) {
      let current: HTMLElement | null = null;
      ref = (element) => {
        if (current) {
          this.elements.delete(current);
          this.observer?.unobserve(current);
          this.leave(impressionId);
        }
        current = element;
        if (element) {
          this.elements.set(element, impressionId);
          this.observer?.observe(element);
        }
      };
      this.refs.set(impressionId, ref);
    }
    return ref;
  }

  /** Records a click and sends it at once: the click usually navigates away. */
  click(impressionId: string): void {
    this.queue.add({ impression_id: impressionId, type: "click", occurred_at: now() });
    void this.queue.flush(true);
  }

  /** Starts observing and timing; returns the cleanup, which flushes what is left. */
  start(): () => void {
    const observer = new IntersectionObserver((entries) => this.onIntersect(entries), {
      threshold: 0.5,
    });
    this.observer = observer;
    for (const element of this.elements.keys()) observer.observe(element);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        for (const id of this.inView) this.startTimer(id);
      } else {
        this.stopTimers();
        void this.queue.flush(true);
      }
    };
    const onPageHide = () => void this.queue.flush(true);
    const interval = setInterval(() => {
      if (this.queue.size > 0) void this.queue.flush();
    }, FLUSH_MS);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      observer.disconnect();
      this.observer = null;
      clearInterval(interval);
      this.stopTimers();
      this.inView.clear();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      void this.queue.flush(true);
    };
  }

  private onIntersect(entries: IntersectionObserverEntry[]): void {
    for (const entry of entries) {
      const id = this.elements.get(entry.target);
      if (!id) continue;
      if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
        this.inView.add(id);
        this.startTimer(id);
      } else {
        this.leave(id);
      }
    }
  }

  private leave(id: string): void {
    this.inView.delete(id);
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
  }

  private startTimer(id: string): void {
    if (viewed.has(id) || this.timers.has(id) || document.visibilityState !== "visible") return;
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

function now(): string {
  return new Date().toISOString();
}

/**
 * One tracker for the lifetime of the component (For You's "Picked for you"). `covered`: the
 * activity panel lies over the cards, so none of them is seen meanwhile and no view is counted.
 */
export function useImpressions(
  covered = false,
  send: Send = sendRecommendationEvents,
): ImpressionTracker {
  const [tracker] = useState(() => new ImpressionTracker(send));
  useEffect(() => (covered ? undefined : tracker.start()), [tracker, covered]);
  return tracker;
}
