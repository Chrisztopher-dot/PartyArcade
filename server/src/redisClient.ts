import { createClient, type RedisClientType } from 'redis';
import { logger } from './logger.js';

interface MemoryEntry {
  value: string;
  expiresAt: number | null;
}

interface MemoryListEntry {
  items: string[];
  expiresAt: number | null;
}

function maskRedisUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.password) u.password = '***';
    if (u.username) u.username = '***';
    return u.toString();
  } catch {
    return '[REDACTED_REDIS_URL]';
  }
}

const MAX_MEMORY_KEYS = 5_000;
const MAX_MEMORY_LISTS = 1_000;
const MAX_MEMORY_COUNTERS = 10_000;

function evictIfFull<V>(map: Map<string, V>, maxEntries: number, incomingKey: string): void {
  if (map.has(incomingKey) || map.size < maxEntries) return;
  const oldestKey = map.keys().next().value;
  if (oldestKey !== undefined) {
    map.delete(oldestKey);
  }
}

/**
 * Redis client wrapper with automatic in-memory fallback for local development
 * when Redis is not running.
 */
class RedisStore {
  private client: RedisClientType | null = null;
  private pubClient: RedisClientType | null = null;
  private subClient: RedisClientType | null = null;
  private connected = false;
  private hasConnectedOnce = false;
  private mode: 'redis' | 'memory' = 'memory';
  private memory = new Map<string, MemoryEntry>();
  private memoryLists = new Map<string, MemoryListEntry>();
  private memoryCounters = new Map<string, { count: number; expiresAt: number }>();
  private cleanupTimer: NodeJS.Timeout | null = null;

  async init(redisUrl?: string): Promise<void> {
    if (!redisUrl) {
      logger.warn('REDIS_URL not configured — using in-memory fallback store');
      this.startMemoryCleanup();
      return;
    }

    try {
      const baseOptions = {
        url: redisUrl,
        socket: {
          connectTimeout: 2500,
          reconnectStrategy: (retries: number) => {
            if (!this.hasConnectedOnce && retries > 2) return false;
            return Math.min(500 * Math.pow(2, Math.min(retries, 5)), 15_000);
          },
        },
      };

      const client: RedisClientType = createClient(baseOptions);
      client.on('error', (err) => {
        if (this.connected) {
          logger.error({ err: err.message }, 'Redis client error');
        }
        this.startMemoryCleanup();
      });
      client.on('ready', () => {
        this.connected = true;
        this.hasConnectedOnce = true;
        this.mode = 'redis';
        logger.info('Redis connection ready');
      });
      client.on('end', () => {
        this.connected = false;
        this.startMemoryCleanup();
      });

      await client.connect();
      await client.ping();

      const pubClient = client.duplicate();
      const subClient = client.duplicate();
      pubClient.on('error', (err) => logger.warn({ err: err.message }, 'Redis pubClient error'));
      subClient.on('error', (err) => logger.warn({ err: err.message }, 'Redis subClient error'));
      await Promise.all([pubClient.connect(), subClient.connect()]);

      this.client = client;
      this.pubClient = pubClient;
      this.subClient = subClient;
      this.connected = true;
      this.hasConnectedOnce = true;
      this.mode = 'redis';
      logger.info({ redisUrl: maskRedisUrl(redisUrl) }, 'Connected to Redis & Socket.io adapter');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn({ err: message }, 'Redis unavailable — automatically falling back to in-memory store');
      this.connected = false;
      this.mode = 'memory';
      this.client = null;
      this.pubClient = null;
      this.subClient = null;
      this.startMemoryCleanup();
    }
  }

  private startMemoryCleanup(): void {
    if (this.cleanupTimer) return;
    this.cleanupTimer = setInterval(() => {
      const now = Date.now();
      for (const [key, entry] of this.memory.entries()) {
        if (entry.expiresAt !== null && entry.expiresAt <= now) {
          this.memory.delete(key);
        }
      }
      for (const [key, entry] of this.memoryLists.entries()) {
        if (entry.expiresAt !== null && entry.expiresAt <= now) {
          this.memoryLists.delete(key);
        }
      }
      for (const [key, entry] of this.memoryCounters.entries()) {
        if (entry.expiresAt <= now) {
          this.memoryCounters.delete(key);
        }
      }
    }, 60_000);
    this.cleanupTimer.unref();
  }

  isRedisConnected(): boolean {
    return this.connected && this.client !== null;
  }

  getMode(): 'redis' | 'memory' {
    return this.isRedisConnected() ? 'redis' : 'memory';
  }

  getAdapterClients(): { pubClient: RedisClientType; subClient: RedisClientType } | null {
    if (this.isRedisConnected() && this.pubClient && this.subClient) {
      return { pubClient: this.pubClient, subClient: this.subClient };
    }
    return null;
  }

  async get(key: string): Promise<string | null> {
    if (this.isRedisConnected() && this.client) {
      try {
        return await this.client.get(key);
      } catch (err) {
        logger.warn({ err: err instanceof Error ? err.message : 'redis_error' }, 'Redis GET failed, falling back to memory');
      }
    }
    const entry = this.memory.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.memory.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (this.isRedisConnected() && this.client) {
      try {
        if (ttlSeconds && ttlSeconds > 0) {
          await this.client.set(key, value, { EX: ttlSeconds });
        } else {
          await this.client.set(key, value);
        }
        return;
      } catch (err) {
        logger.warn({ err: err instanceof Error ? err.message : 'redis_error' }, 'Redis SET failed, falling back to memory');
      }
    }
    evictIfFull(this.memory, MAX_MEMORY_KEYS, key);
    this.memory.set(key, {
      value,
      expiresAt: ttlSeconds && ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null,
    });
  }

  /** Atomic set-if-not-exists (returns true if created, false if key already existed). */
  async setNx(key: string, value: string, ttlSeconds?: number): Promise<boolean> {
    if (this.isRedisConnected() && this.client) {
      try {
        const res =
          ttlSeconds && ttlSeconds > 0
            ? await this.client.set(key, value, { NX: true, EX: ttlSeconds })
            : await this.client.set(key, value, { NX: true });
        return res === 'OK';
      } catch (err) {
        logger.warn({ err: err instanceof Error ? err.message : 'redis_error' }, 'Redis SET NX failed, falling back to memory');
      }
    }
    const existing = this.memory.get(key);
    const now = Date.now();
    if (existing && (existing.expiresAt === null || existing.expiresAt > now)) {
      return false;
    }
    evictIfFull(this.memory, MAX_MEMORY_KEYS, key);
    this.memory.set(key, {
      value,
      expiresAt: ttlSeconds && ttlSeconds > 0 ? now + ttlSeconds * 1000 : null,
    });
    return true;
  }

  async del(key: string): Promise<void> {
    if (this.isRedisConnected() && this.client) {
      try {
        await this.client.del(key);
      } catch (err) {
        logger.warn({ err: err instanceof Error ? err.message : 'redis_error' }, 'Redis DEL failed');
      }
    }
    this.memory.delete(key);
    this.memoryLists.delete(key);
    this.memoryCounters.delete(key);
  }

  /**
   * Non-blocking SCAN iterator replacement for Redis KEYS (avoids O(N) blocking).
   */
  async scanKeys(pattern: string, maxKeys = 5000): Promise<string[]> {
    if (this.isRedisConnected() && this.client) {
      try {
        const out: string[] = [];
        for await (const keys of this.client.scanIterator({ MATCH: pattern, COUNT: 100 })) {
          for (const key of keys) {
            out.push(key);
            if (out.length >= maxKeys) break;
          }
          if (out.length >= maxKeys) break;
        }
        return out;
      } catch (err) {
        logger.warn({ err: err instanceof Error ? err.message : 'redis_error' }, 'Redis SCAN failed');
      }
    }
    const prefix = pattern.replace(/\*$/, '');
    const now = Date.now();
    const out: string[] = [];
    for (const [k, entry] of this.memory.entries()) {
      if (entry.expiresAt !== null && entry.expiresAt <= now) {
        this.memory.delete(k);
        continue;
      }
      if (k.startsWith(prefix)) {
        out.push(k);
        if (out.length >= maxKeys) break;
      }
    }
    return out;
  }

  /** Backwards-compatible alias that delegates to non-blocking SCAN. */
  async keys(pattern: string): Promise<string[]> {
    return this.scanKeys(pattern);
  }

  // ---------------- Atomic List Ops (for Draw & Guess strokes) ----------------
  async rPush(key: string, value: string, maxLen = 300, ttlSeconds?: number): Promise<number> {
    if (this.isRedisConnected() && this.client) {
      try {
        const len = await this.client.rPush(key, value);
        if (len > maxLen) {
          await this.client.lTrim(key, len - maxLen, -1);
        }
        if (ttlSeconds && ttlSeconds > 0) {
          await this.client.expire(key, ttlSeconds);
        }
        return Math.min(len, maxLen);
      } catch (err) {
        logger.warn({ err: err instanceof Error ? err.message : 'redis_error' }, 'Redis RPUSH failed, falling back to memory');
      }
    }
    const now = Date.now();
    let entry = this.memoryLists.get(key);
    if (!entry || (entry.expiresAt !== null && entry.expiresAt <= now)) {
      evictIfFull(this.memoryLists, MAX_MEMORY_LISTS, key);
      entry = { items: [], expiresAt: null };
      this.memoryLists.set(key, entry);
    }
    entry.items.push(value);
    if (entry.items.length > maxLen) {
      entry.items.splice(0, entry.items.length - maxLen);
    }
    if (ttlSeconds && ttlSeconds > 0) {
      entry.expiresAt = now + ttlSeconds * 1000;
    }
    return entry.items.length;
  }

  async lPopRight(key: string): Promise<string | null> {
    if (this.isRedisConnected() && this.client) {
      try {
        return await this.client.rPop(key);
      } catch (err) {
        logger.warn({ err: err instanceof Error ? err.message : 'redis_error' }, 'Redis RPOP failed');
      }
    }
    const entry = this.memoryLists.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.memoryLists.delete(key);
      return null;
    }
    return entry.items.pop() ?? null;
  }

  async lRange(key: string, start = 0, stop = -1): Promise<string[]> {
    if (this.isRedisConnected() && this.client) {
      try {
        return await this.client.lRange(key, start, stop);
      } catch (err) {
        logger.warn({ err: err instanceof Error ? err.message : 'redis_error' }, 'Redis LRANGE failed');
      }
    }
    const entry = this.memoryLists.get(key);
    if (!entry) return [];
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.memoryLists.delete(key);
      return [];
    }
    if (stop === -1) return entry.items.slice(start);
    return entry.items.slice(start, stop + 1);
  }

  async lLen(key: string): Promise<number> {
    if (this.isRedisConnected() && this.client) {
      try {
        return await this.client.lLen(key);
      } catch (err) {
        logger.warn({ err: err instanceof Error ? err.message : 'redis_error' }, 'Redis LLEN failed');
      }
    }
    const entry = this.memoryLists.get(key);
    if (!entry) return 0;
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.memoryLists.delete(key);
      return 0;
    }
    return entry.items.length;
  }

  // ---------------- Distributed Counter (for Rate Limiting) ----------------
  async incrWithExpiry(key: string, windowMs: number): Promise<number> {
    if (this.isRedisConnected() && this.client) {
      try {
        const count = await this.client.incr(key);
        if (count === 1) {
          await this.client.pExpire(key, windowMs);
        }
        return count;
      } catch (err) {
        logger.warn({ err: err instanceof Error ? err.message : 'redis_error' }, 'Redis INCR failed, falling back to memory');
      }
    }
    const now = Date.now();
    const existing = this.memoryCounters.get(key);
    if (!existing || existing.expiresAt <= now) {
      evictIfFull(this.memoryCounters, MAX_MEMORY_COUNTERS, key);
      this.memoryCounters.set(key, { count: 1, expiresAt: now + windowMs });
      return 1;
    }
    existing.count += 1;
    return existing.count;
  }

  getStatus(): { mode: 'redis' | 'memory'; connected: boolean } {
    return {
      mode: this.getMode(),
      connected: this.isRedisConnected(),
    };
  }

  async close(): Promise<void> {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    const closers: Promise<unknown>[] = [];
    if (this.client?.isOpen) closers.push(this.client.quit());
    if (this.pubClient?.isOpen) closers.push(this.pubClient.quit());
    if (this.subClient?.isOpen) closers.push(this.subClient.quit());
    await Promise.allSettled(closers);
    this.connected = false;
  }
}

export const redisStore = new RedisStore();
