import crypto from 'node:crypto';
import { config } from '../config.js';
import { logger } from '../logger.js';

export interface ParsedSentryDsn {
  dsn: string;
  publicKey: string;
  projectId: string;
  envelopeUrl: string;
}

export interface SentryContext {
  source?: string;
  method?: string;
  path?: string;
  extra?: Record<string, unknown>;
}

const SENSITIVE_KEY_REGEX =
  /^(authorization|cookie|set-cookie|x-api-key|x-session-token|x-room-code|sessiontoken|token|password|secret|apikey|api_key|redisurl|redis_url|dsn|sentry_dsn|llm_api_key)$/i;

const SDK_NAME = 'partyarcade.sentry.lite';
const SDK_VERSION = '1.0.0';
const SEND_TIMEOUT_MS = 3_000;

let activeTarget: ParsedSentryDsn | null = null;
let hooksRegistered = false;

/**
 * Parses a Sentry DSN into its ingest envelope URL and public key.
 * Rejects malformed DSNs and non-HTTPS URLs in production.
 */
export function parseSentryDsn(raw: string, allowLocalHttp = !config.isProd): ParsedSentryDsn | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const isLocalHttp =
    allowLocalHttp &&
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  if (parsed.protocol !== 'https:' && !isLocalHttp) return null;

  const publicKey = parsed.username;
  const segments = parsed.pathname.split('/').filter(Boolean);
  const projectId = segments.pop();
  if (!publicKey || !projectId || !/^\d+$/.test(projectId)) return null;

  const prefix = segments.length > 0 ? `/${segments.join('/')}` : '';
  return {
    dsn: trimmed,
    publicKey,
    projectId,
    envelopeUrl: `${parsed.protocol}//${parsed.host}${prefix}/api/${projectId}/envelope/`,
  };
}

/** Strips secrets, tokens, Redis URLs, and 4-letter room codes from strings. */
export function scrubSensitiveText(input: string): string {
  return input
    .replace(/\b(?:AIza|ASIA|AKIA)[0-9A-Za-z_-]{16,}\b/g, '[REDACTED_KEY]')
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED_KEY]')
    .replace(/\brediss?:\/\/[^\s"'<>]+/gi, '[REDACTED_REDIS_URL]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/(\/api\/rooms\/)[A-Za-z0-9]{4}\b/gi, '$1[ROOM]')
    .replace(/([?&]room=)[A-Za-z0-9]{4}\b/gi, '$1[ROOM]')
    .replace(
      /["']?\b(sessionToken|token|password|secret|api[_-]?key|sentry_key|roomCode|room)\b["']?\s*([:=])\s*["']?(?!\[ROOM\])([^\s,&"')]+)["']?/gi,
      '$1$2[REDACTED]'
    )
    .slice(0, 1000);
}

/** Recursively redacts sensitive keys and string values before telemetry leaves the server. */
export function scrubExtra(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 3) return '[TRUNCATED]';
  if (typeof value === 'string') return scrubSensitiveText(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 10).map((item) => scrubExtra(item, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 20)) {
      if (SENSITIVE_KEY_REGEX.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = scrubExtra(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

function parseStackFrames(stack?: string): Array<{
  filename: string;
  function: string;
  lineno?: number;
  colno?: number;
  in_app: boolean;
}> {
  if (!stack) return [];
  const frames: Array<{
    filename: string;
    function: string;
    lineno?: number;
    colno?: number;
    in_app: boolean;
  }> = [];

  for (const line of stack.split('\n').slice(1, 25)) {
    const match =
      line.match(/^\s*at\s+(?:(.+?)\s+\()?(.+?):(\d+):(\d+)\)?$/) ??
      line.match(/^\s*at\s+()(.+?):(\d+):(\d+)$/);
    if (!match) continue;
    const fn = match[1]?.trim() || '<anonymous>';
    const filename = scrubSensitiveText(match[2].trim());
    frames.push({
      function: fn,
      filename,
      lineno: Number(match[3]),
      colno: Number(match[4]),
      in_app: !filename.includes('node_modules') && !filename.startsWith('node:'),
    });
  }
  // Sentry expects frames ordered oldest-to-newest
  return frames.reverse();
}

export function shouldSampleTrace(sampleRate = config.sentryTracesSampleRate, rng = Math.random): boolean {
  if (sampleRate <= 0) return false;
  if (sampleRate >= 1) return true;
  return rng() < sampleRate;
}

export function buildServerSentryEnvelope(
  err: unknown,
  target: ParsedSentryDsn,
  context: SentryContext = {},
  environment = config.sentryEnvironment
): string {
  const errorObj = err instanceof Error ? err : new Error(typeof err === 'string' ? err : 'Unknown server error');
  const eventId = crypto.randomBytes(16).toString('hex');
  const nowIso = new Date().toISOString();

  const header = {
    event_id: eventId,
    sent_at: nowIso,
    dsn: target.dsn,
    sdk: { name: SDK_NAME, version: SDK_VERSION },
  };

  const itemHeader = {
    type: 'event',
    content_type: 'application/json',
  };

  const sanitizedPath = context.path ? scrubSensitiveText(context.path.split('?')[0]) : undefined;
  const payload: Record<string, unknown> = {
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: 'node',
    level: 'error',
    environment,
    sdk: { name: SDK_NAME, version: SDK_VERSION },
    tags: {
      source: context.source || 'server',
      traces_sample_rate: String(config.sentryTracesSampleRate),
    },
    exception: {
      values: [
        {
          type: errorObj.name || 'Error',
          value: scrubSensitiveText(errorObj.message || 'Unknown error'),
          stacktrace: {
            frames: parseStackFrames(errorObj.stack),
          },
        },
      ],
    },
  };

  if (context.method || sanitizedPath) {
    payload.request = {
      method: context.method,
      url: sanitizedPath,
    };
  }
  if (context.extra) {
    payload.extra = scrubExtra(context.extra);
  }

  return `${JSON.stringify(header)}\n${JSON.stringify(itemHeader)}\n${JSON.stringify(payload)}`;
}

/**
 * Initializes optional server-side Sentry reporting ONLY when SENTRY_DSN is set.
 * Safe no-op otherwise — pino logging continues unchanged.
 */
export function initServerSentry(dsn: string | undefined = config.sentryDsn): boolean {
  if (!dsn) {
    activeTarget = null;
    return false;
  }

  const parsed = parseSentryDsn(dsn);
  if (!parsed) {
    logger.warn('SENTRY_DSN is invalid — continuing with pino logging only');
    activeTarget = null;
    return false;
  }

  activeTarget = parsed;

  if (!hooksRegistered) {
    hooksRegistered = true;
    process.on('unhandledRejection', (reason) => {
      void captureServerException(reason, { source: 'unhandledRejection' });
    });
    // Observes fatal exceptions without swallowing Node's crash behavior
    process.on('uncaughtExceptionMonitor', (err) => {
      void captureServerException(err, { source: 'uncaughtException' });
    });
  }

  logger.info(
    { environment: config.sentryEnvironment, tracesSampleRate: config.sentryTracesSampleRate },
    'Optional Sentry error tracking enabled'
  );
  return true;
}

/** Sends a scrubbed error event to Sentry if enabled. Never throws or blocks request handling. */
export async function captureServerException(err: unknown, context: SentryContext = {}): Promise<boolean> {
  if (!activeTarget) return false;
  const target = activeTarget;

  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const body = buildServerSentryEnvelope(err, target, context);
    const controller = new AbortController();
    timeout = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);

    const res = await fetch(target.envelopeUrl, {
      method: 'POST',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${target.publicKey}, sentry_client=${SDK_NAME}/${SDK_VERSION}`,
      },
      body,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export function isServerSentryEnabled(): boolean {
  return activeTarget !== null;
}
