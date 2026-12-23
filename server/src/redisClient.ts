import { createClient, type RedisClientType } from 'redis';
import { logger } from './logger.js';

interface MemoryEntry {
  value: string;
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

/**
 * Redis client wrapper with automatic in-memory fallback for local development
 * when Redis is not running.
 */
class RedisStore {
  private client: RedisClientType | null = null;
  private pubClient: RedisClientType | null = null;
  private subClient: RedisClientType | null = null;
  private connected = false;
  private mode: 'redis' | 'memory' = 'memory';
  private memory = new Map<string, MemoryEntry>();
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
            if (retries > 2) return false;
            return Math.min(retries * 300, 1000);
          },
        },
      };

      const client: RedisClientType = createClient(baseOptions);
      client.on('error', (err) => {
        if (this.connected) {
          logger.error({ err: err.message }, 'Redis client error');
        }
      });
      client.on('ready', () => {
        this.connected = true;
        this.mode = 'redis';
        logger.info('Redis connection ready');
      });
      client.on('end', () => {
        this.connected = false;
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
    this.memory.set(key, {
      value,
      expiresAt: ttlSeconds && ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null,
    });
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
  }

  async keys(pattern: string): Promise<string[]> {
    if (this.isRedisConnected() && this.client) {
      try {
        return await this.client.keys(pattern);
      } catch (err) {
        logger.warn({ err: err instanceof Error ? err.message : 'redis_error' }, 'Redis KEYS failed');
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
      if (k.startsWith(prefix)) out.push(k);
    }
    return out;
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
