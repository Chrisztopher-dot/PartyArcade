import { redisStore } from '../redisClient.js';

/**
 * Per-socket rate limiter for Socket.io events.
 * Uses in-memory sliding window for single-node/fallback mode and
 * Redis INCR+PEXPIRE (`allowAsync`) when horizontally scaled with Redis.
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

  async allowAsync(socketId: string, event: string, maxEvents: number, windowMs: number): Promise<boolean> {
    if (!redisStore.isRedisConnected()) {
      return this.allow(socketId, event, maxEvents, windowMs);
    }
    const windowBucket = Math.floor(Date.now() / windowMs);
    const key = `rl:${event}:${socketId}:${windowBucket}`;
    const count = await redisStore.incrWithExpiry(key, windowMs);
    return count <= maxEvents;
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
