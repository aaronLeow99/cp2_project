// Whether the server can be reached (A1.08). There is no network package: the app's own requests
// say so. One that got no answer starts a check of the server; if that fails too, the connection
// counts as lost, and the check repeats until something answers. No React Native APIs here, so
// tests/mobile/connection.test.mjs can run it.

/** Waits between two checks while the connection is lost; the last one repeats. */
const WAITS_MS = [3_000, 5_000, 10_000, 20_000];

export class Connection {
  private probe: (() => Promise<unknown>) | null = null;
  private readonly changed = new Set<() => void>();
  private readonly returned = new Set<() => void>();
  private foreground = true;
  private isLost = false;
  private tries = 0;
  private checking: Promise<void> | null = null;
  /** Counts answers, so a check that began before the last one cannot report a loss after it. */
  private answers = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** Starts watching. `probe` resolves when the server gave any answer and rejects when it did not. */
  start(probe: () => Promise<unknown>): () => void {
    this.probe = probe;
    return () => {
      clearTimeout(this.timer);
      this.probe = null;
      this.set(false);
    };
  }

  readonly lost = (): boolean => this.isLost;

  /** Calls `listener` when `lost()` changes. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.changed.add(listener);
    return () => this.changed.delete(listener);
  };

  /** Calls `listener` each time a lost connection is back. */
  onReturn(listener: () => void): () => void {
    this.returned.add(listener);
    return () => this.returned.delete(listener);
  }

  /** A request got an answer, whatever it said. */
  answered(): void {
    this.answers++;
    this.checking = null;
    if (!this.isLost) return;
    clearTimeout(this.timer);
    this.set(false);
    for (const listener of [...this.returned]) listener();
  }

  /** A request got no answer: one slow request alone does not count as a lost connection. */
  failed(): void {
    if (!this.isLost) void this.check();
  }

  /** Checks the server now; also what Retry does. */
  check(): Promise<void> {
    if (this.checking) return this.checking;
    const checking: Promise<void> = this.run().finally(() => {
      if (this.checking === checking) this.checking = null;
    });
    this.checking = checking;
    return checking;
  }

  /** Android stops the timers of a backgrounded app, so nothing is checked there. */
  setForeground(active: boolean): void {
    if (active === this.foreground) return;
    this.foreground = active;
    clearTimeout(this.timer);
    if (active && this.isLost) {
      this.tries = 0;
      void this.check();
    }
  }

  private async run(): Promise<void> {
    const probe = this.probe;
    if (!probe) return;
    clearTimeout(this.timer);
    const { answers } = this;
    try {
      await probe();
    } catch {
      if (this.probe !== probe || this.answers !== answers) return;
      this.set(true);
      if (!this.foreground) return;
      this.timer = setTimeout(() => void this.check(), WAITS_MS[Math.min(this.tries++, WAITS_MS.length - 1)]);
      return;
    }
    if (this.probe === probe) this.answered();
  }

  private set(lost: boolean): void {
    if (!lost) this.tries = 0;
    if (lost === this.isLost) return;
    this.isLost = lost;
    for (const listener of [...this.changed]) listener();
  }
}

/** The app's one connection; reports before `start` change nothing. */
export const connection = new Connection();
