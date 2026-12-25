/**
 * Sliding-window rate limiter, one per TMS API key.
 * The TMS allows 30 requests/minute per key; we use 28 to leave headroom.
 * Lower priority number = served first (writes before reads before polling).
 */
export type Priority = 0 | 1 | 2; // 0 = write, 1 = conversation read, 2 = background polling

interface Waiter {
  priority: Priority;
  seq: number;
  resolve: () => void;
}

export class RateLimiter {
  private stamps: number[] = [];
  private waiters: Waiter[] = [];
  private pausedUntil = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private seq = 0;

  constructor(
    private readonly limit = 28,
    private readonly windowMs = 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  /** Wait for a slot. */
  acquire(priority: Priority = 1): Promise<void> {
    return new Promise((resolve) => {
      this.waiters.push({ priority, seq: this.seq++, resolve });
      this.waiters.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
      this.drain();
    });
  }

  /** The server said 429: stop sending for `ms`. */
  pause(ms: number) {
    this.pausedUntil = Math.max(this.pausedUntil, this.now() + ms);
    this.drain();
  }

  /** Requests used in the current window (for the integration page). */
  stats() {
    this.prune();
    return { used: this.stamps.length, limit: this.limit, queued: this.waiters.length, pausedMs: Math.max(0, this.pausedUntil - this.now()) };
  }

  private prune() {
    const cutoff = this.now() - this.windowMs;
    while (this.stamps.length && this.stamps[0] <= cutoff) this.stamps.shift();
  }

  private drain() {
    if (this.timer) return;
    for (;;) {
      if (!this.waiters.length) return;
      this.prune();
      const t = this.now();
      if (t < this.pausedUntil) return this.schedule(this.pausedUntil - t);
      if (this.stamps.length >= this.limit) return this.schedule(this.stamps[0] + this.windowMs - t + 5);
      this.stamps.push(t);
      this.waiters.shift()!.resolve();
    }
  }

  private schedule(ms: number) {
    this.timer = setTimeout(() => {
      this.timer = null;
      this.drain();
    }, Math.max(1, ms));
  }
}
