import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';
import { assertSafeExternalUrl } from './utils/safeFetch.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load local server/.env first, then monorepo root .env (existing process.env always wins)
dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

const EnvSchema = z.object({
  NODE_ENV: z.preprocess(emptyToUndefined, z.enum(['development', 'production', 'test']).default('development')),
  PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(65535).default(3001)),
  TRUST_PROXY_HOPS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(0).max(10).default(1)),
  LOG_LEVEL: z.preprocess(
    emptyToUndefined,
    z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional()
  ),
  CORS_ORIGIN: z.preprocess(emptyToUndefined, z.string().default('http://localhost:5173,http://localhost:8080')),
  REDIS_URL: z.preprocess(emptyToUndefined, z.string().optional()),
  REQUIRE_REDIS_TLS: z.preprocess(
    emptyToUndefined,
    z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => v === 'true')
  ),
  ROOM_TTL_SECONDS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(60).max(86400).default(7200)),
  TRIVIA_API_URL: z.preprocess(emptyToUndefined, z.string().url().default('https://opentdb.com/api.php')),
  TRIVIA_CACHE_TTL_SECONDS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(60).max(86400).default(3600)),
  // Optional remote JSON feed URL for rolling out fresh questions & word lists over time
  CONTENT_FEED_URL: z.preprocess(emptyToUndefined, z.string().url().optional()),
  // Optional server-only LLM API key (never expose via VITE_* or API responses)
  LLM_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  LLM_API_URL: z.preprocess(emptyToUndefined, z.string().url().optional()),
  LLM_MODEL: z.preprocess(emptyToUndefined, z.string().min(1).max(80).optional()),
  LLM_RATE_LIMIT_MAX: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(60).default(5)),
  LLM_RATE_LIMIT_WINDOW_MINUTES: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(1440).default(15)),
  LLM_DAILY_MAX_CALLS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(5000).default(100)),
  // Optional Sentry error tracking (server-only DSN — leave empty to disable)
  SENTRY_DSN: z.preprocess(emptyToUndefined, z.string().optional()),
  SENTRY_TRACES_SAMPLE_RATE: z.preprocess(emptyToUndefined, z.coerce.number().min(0).max(1).default(0.05)),
  SENTRY_ENVIRONMENT: z.preprocess(emptyToUndefined, z.string().min(1).max(40).optional()),
});

export type AppConfig = {
  nodeEnv: 'development' | 'production' | 'test';
  isProd: boolean;
  port: number;
  trustProxyHops: number;
  logLevel: string;
  corsOrigins: string[];
  redisUrl?: string;
  roomTtlSeconds: number;
  triviaApiUrl: string;
  triviaCacheTtlSeconds: number;
  contentFeedUrl?: string;
  hasLlmKey: boolean;
  llmApiUrl?: string;
  llmModel?: string;
  llmRateLimitMax: number;
  llmRateLimitWindowMs: number;
  llmDailyMaxCalls: number;
  sentryDsn?: string;
  sentryTracesSampleRate: number;
  sentryEnvironment: string;
};

export function loadConfig(rawEnv: NodeJS.ProcessEnv = process.env): AppConfig {
  // Guard against accidentally exposing sensitive secrets to the Vite frontend bundle
  for (const key of Object.keys(rawEnv)) {
    if (key.startsWith('VITE_') && /(SECRET|KEY|TOKEN|PASSWORD|CREDENTIAL|PRIVATE)/i.test(key)) {
      throw new Error(`Unsafe public env var detected (${key}). Never prefix secrets with VITE_.`);
    }
  }

  const parsed = EnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${fields}`);
  }

  const data = parsed.data;
  const isProd = data.NODE_ENV === 'production';

  const corsOrigins = data.CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (isProd && corsOrigins.includes('*')) {
    throw new Error('CORS_ORIGIN wildcard (*) is forbidden in production.');
  }

  if (data.REDIS_URL && !/^rediss?:\/\//.test(data.REDIS_URL)) {
    throw new Error('REDIS_URL must start with redis:// or rediss://');
  }
  if (isProd && data.REQUIRE_REDIS_TLS && data.REDIS_URL && !data.REDIS_URL.startsWith('rediss://')) {
    throw new Error('REQUIRE_REDIS_TLS=true requires REDIS_URL to use rediss:// (TLS in transit).');
  }

  assertSafeExternalUrl(new URL(data.TRIVIA_API_URL), isProd, 'TRIVIA_API_URL');

  if (data.CONTENT_FEED_URL) {
    assertSafeExternalUrl(new URL(data.CONTENT_FEED_URL), isProd, 'CONTENT_FEED_URL');
  }

  if (data.LLM_API_URL) {
    assertSafeExternalUrl(new URL(data.LLM_API_URL), isProd, 'LLM_API_URL');
  }

  const sentryDsn = data.SENTRY_DSN?.trim() || undefined;
  if (sentryDsn) {
    let parsedDsn: URL;
    try {
      parsedDsn = new URL(sentryDsn);
    } catch {
      throw new Error('SENTRY_DSN must be a valid Sentry DSN URL.');
    }
    assertSafeExternalUrl(parsedDsn, isProd, 'SENTRY_DSN');
    const projectId = parsedDsn.pathname.split('/').filter(Boolean).pop();
    if (!parsedDsn.username || !projectId || !/^\d+$/.test(projectId)) {
      throw new Error('SENTRY_DSN must include a public key and numeric project ID.');
    }
  }

  return {
    nodeEnv: data.NODE_ENV,
    isProd,
    port: data.PORT,
    trustProxyHops: data.TRUST_PROXY_HOPS,
    logLevel: data.LOG_LEVEL ?? (isProd ? 'info' : 'debug'),
    corsOrigins,
    redisUrl: data.REDIS_URL || undefined,
    roomTtlSeconds: data.ROOM_TTL_SECONDS,
    triviaApiUrl: data.TRIVIA_API_URL,
    triviaCacheTtlSeconds: data.TRIVIA_CACHE_TTL_SECONDS,
    contentFeedUrl: data.CONTENT_FEED_URL || undefined,
    hasLlmKey: Boolean(data.LLM_API_KEY?.trim()),
    llmApiUrl: data.LLM_API_URL || undefined,
    llmModel: data.LLM_MODEL?.trim() || undefined,
    llmRateLimitMax: data.LLM_RATE_LIMIT_MAX,
    llmRateLimitWindowMs: data.LLM_RATE_LIMIT_WINDOW_MINUTES * 60_000,
    llmDailyMaxCalls: data.LLM_DAILY_MAX_CALLS,
    sentryDsn,
    sentryTracesSampleRate: data.SENTRY_TRACES_SAMPLE_RATE,
    sentryEnvironment: data.SENTRY_ENVIRONMENT?.trim() || data.NODE_ENV,
  };
}

export const config = loadConfig();
