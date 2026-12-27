export interface ParsedClientSentryDsn {
  dsn: string;
  publicKey: string;
  projectId: string;
  envelopeUrl: string;
}

export interface ClientSentryContext {
  source?: string;
  componentStack?: string | null;
}

const SDK_NAME = 'partyarcade.sentry.lite';
const SDK_VERSION = '1.0.0';
const MAX_EVENTS_PER_SESSION = 10;
const DEDUPE_WINDOW_MS = 5_000;
const DEFAULT_TRACES_SAMPLE_RATE = 0.05;

let activeTarget: ParsedClientSentryDsn | null = null;
let listenersInstalled = false;
let sentCount = 0;
const recentFingerprints = new Map<string, number>();

function clampSampleRate(raw: unknown): number {
  const num = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : Number(raw);
  if (!Number.isFinite(num)) return DEFAULT_TRACES_SAMPLE_RATE;
  return Math.min(1, Math.max(0, num));
}

export function getClientTracesSampleRate(
  raw: string | undefined = import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE
): number {
  return clampSampleRate(raw);
}

/** Parses a public Sentry DSN safely in the browser (HTTPS required outside localhost). */
export function parseClientSentryDsn(raw: string): ParsedClientSentryDsn | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const isLocalHttp =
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
    envelopeUrl: `${parsed.protocol}//${parsed.host}${prefix}/api/${projectId}/envelope/?sentry_key=${encodeURIComponent(publicKey)}&sentry_version=7&sentry_client=${encodeURIComponent(`${SDK_NAME}/${SDK_VERSION}`)}`,
  };
}

/** Scrubs room codes, session tokens, API keys, and query secrets from client telemetry. */
export function scrubClientText(input: string): string {
  return input
    .replace(/\b(?:AIza|ASIA|AKIA)[0-9A-Za-z_-]{16,}\b/g, '[REDACTED_KEY]')
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED_KEY]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/([?&]room=)[A-Za-z0-9]{4}\b/gi, '$1[ROOM]')
    .replace(/(\/rooms?\/)[A-Za-z0-9]{4}\b/gi, '$1[ROOM]')
    .replace(
      /["']?\b(sessionToken|token|password|secret|api[_-]?key|sentry_key|roomCode|room)\b["']?\s*([:=])\s*["']?(?!\[ROOM\])([^\s,&"')]+)["']?/gi,
      '$1$2[REDACTED]'
    )
    .slice(0, 1000);
}

function getSafeCurrentUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('room')) {
      url.searchParams.set('room', '[ROOM]');
    }
    url.hash = '';
    return scrubClientText(`${url.origin}${url.pathname}${url.search}`);
  } catch {
    return '';
  }
}

function randomEventId(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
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

  for (const line of stack.split('\n').slice(1, 20)) {
    const match =
      line.match(/^\s*at\s+(?:(.+?)\s+\()?(.+?):(\d+):(\d+)\)?$/) ??
      line.match(/^\s*(.+?)@(.+?):(\d+):(\d+)$/);
    if (!match) continue;
    frames.push({
      function: match[1]?.trim() || '<anonymous>',
      filename: scrubClientText(match[2].trim()),
      lineno: Number(match[3]),
      colno: Number(match[4]),
      in_app: !match[2].includes('node_modules'),
    });
  }
  return frames.reverse();
}

export function buildClientSentryEnvelope(
  err: unknown,
  target: ParsedClientSentryDsn,
  context: ClientSentryContext = {},
  tracesSampleRate = getClientTracesSampleRate()
): string {
  const errorObj = err instanceof Error ? err : new Error(typeof err === 'string' ? err : 'Unknown UI error');
  const eventId = randomEventId();
  const header = {
    event_id: eventId,
    sent_at: new Date().toISOString(),
    dsn: target.dsn,
    sdk: { name: SDK_NAME, version: SDK_VERSION },
  };
  const itemHeader = {
    type: 'event',
    content_type: 'application/json',
  };
  const payload: Record<string, unknown> = {
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: 'javascript',
    level: 'error',
    environment: import.meta.env.MODE || 'production',
    sdk: { name: SDK_NAME, version: SDK_VERSION },
    tags: {
      source: context.source || 'browser',
      traces_sample_rate: String(tracesSampleRate),
    },
    request: {
      url: getSafeCurrentUrl(),
    },
    exception: {
      values: [
        {
          type: errorObj.name || 'Error',
          value: scrubClientText(errorObj.message || 'Unknown error'),
          stacktrace: {
            frames: parseStackFrames(errorObj.stack),
          },
        },
      ],
    },
  };

  if (context.componentStack) {
    payload.extra = {
      componentStack: scrubClientText(context.componentStack),
    };
  }

  return `${JSON.stringify(header)}\n${JSON.stringify(itemHeader)}\n${JSON.stringify(payload)}`;
}

/**
 * Initializes optional browser Sentry reporting ONLY when VITE_SENTRY_DSN is set.
 * Loaded dynamically from main.tsx / ErrorBoundary so it adds 0 bytes when disabled.
 */
export function initClientSentry(
  dsn: string | undefined = import.meta.env.VITE_SENTRY_DSN
): boolean {
  if (!dsn?.trim()) {
    activeTarget = null;
    return false;
  }

  const parsed = parseClientSentryDsn(dsn);
  if (!parsed) {
    activeTarget = null;
    return false;
  }

  activeTarget = parsed;

  if (!listenersInstalled && typeof window !== 'undefined') {
    listenersInstalled = true;
    window.addEventListener('error', (event) => {
      void captureClientException(event.error ?? event.message, { source: 'window.error' });
    });
    window.addEventListener('unhandledrejection', (event) => {
      void captureClientException(event.reason, { source: 'unhandledrejection' });
    });
  }

  return true;
}

/** Captures a scrubbed client exception with dedupe & per-session cap to protect free quota. */
export async function captureClientException(
  err: unknown,
  context: ClientSentryContext = {}
): Promise<boolean> {
  if (!activeTarget) {
    // Allow lazy call directly from ErrorBoundary before global init finishes
    const configured = import.meta.env.VITE_SENTRY_DSN;
    if (!configured?.trim() || !initClientSentry(configured)) {
      return false;
    }
  }
  const target = activeTarget;
  if (!target || sentCount >= MAX_EVENTS_PER_SESSION) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;

  const message = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const fingerprint = `${context.source || 'browser'}:${scrubClientText(message)}`;
  const now = Date.now();
  const lastSeen = recentFingerprints.get(fingerprint);
  if (lastSeen && now - lastSeen < DEDUPE_WINDOW_MS) {
    return false;
  }
  recentFingerprints.set(fingerprint, now);
  sentCount += 1;

  try {
    const body = buildClientSentryEnvelope(err, target, context);
    const res = await fetch(target.envelopeUrl, {
      method: 'POST',
      keepalive: true,
      headers: {
        // text/plain avoids unnecessary CORS preflight on Sentry envelope ingest
        'Content-Type': 'text/plain;charset=UTF-8',
      },
      body,
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function resetClientSentryForTests(): void {
  activeTarget = null;
  sentCount = 0;
  recentFingerprints.clear();
}
