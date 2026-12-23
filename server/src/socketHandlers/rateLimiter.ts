/**
 * Simple in-memory per-socket sliding-window rate limiter for Socket.io events
 * (e.g. draw strokes, emoji reactions, guesses, room creation).
 */
export class SocketRateLimiter {
  private buckets = new Map<string, number[]>();

  allow(socketId: string, event: string, maxEvents: number, windowMs: number): boolean {
    const key = `${socketId}:${event}`;
    const now = Date.now();
    const cutoff = now - windowMs;
    const timestamps = this.buckets.get(key) ?? [];
    const active = timestamps.filter((t) => t > cutoff);

    if (active.length >= maxEvents) {
      this.buckets.set(key, active);
      return false;
    }

    active.push(now);
    this.buckets.set(key, active);
    return true;
  }

  cleanupSocket(socketId: string): void {
    const prefix = `${socketId}:`;
    for (const key of this.buckets.keys()) {
      if (key.startsWith(prefix)) {
        this.buckets.delete(key);
      }
    }
  }
}

export const socketRateLimiter = new SocketRateLimiter();
