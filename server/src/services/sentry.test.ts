import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../config.js';
import {
  buildServerSentryEnvelope,
  captureServerException,
  initServerSentry,
  isServerSentryEnabled,
  parseSentryDsn,
  scrubExtra,
  scrubSensitiveText,
  shouldSampleTrace,
} from './sentry.js';

describe('Server Sentry optional integration', () => {
  afterEach(() => {
    initServerSentry(undefined);
    vi.restoreAllMocks();
  });

  it('validates optional SENTRY_DSN and low default tracesSampleRate in loadConfig', () => {
    const empty = loadConfig({ NODE_ENV: 'production' });
    expect(empty.sentryDsn).toBeUndefined();
    expect(empty.sentryTracesSampleRate).toBe(0.05);

    const valid = loadConfig({
      NODE_ENV: 'production',
      SENTRY_DSN: 'https://publickey123@o12345.ingest.us.sentry.io/987654',
      SENTRY_TRACES_SAMPLE_RATE: '0.1',
      SENTRY_ENVIRONMENT: 'staging',
    });
    expect(valid.sentryDsn).toBe('https://publickey123@o12345.ingest.us.sentry.io/987654');
    expect(valid.sentryTracesSampleRate).toBe(0.1);
    expect(valid.sentryEnvironment).toBe('staging');

    expect(() =>
      loadConfig({ NODE_ENV: 'production', SENTRY_DSN: 'http://pub@o1.ingest.sentry.io/123' })
    ).toThrow(/HTTPS/);

    expect(() =>
      loadConfig({ NODE_ENV: 'production', SENTRY_DSN: 'https://only-host.example.com/not-a-id' })
    ).toThrow(/project ID/);
  });

  it('parses SaaS and self-hosted DSNs and rejects malformed values', () => {
    const parsed = parseSentryDsn('https://abc123@o42.ingest.de.sentry.io/777', false);
    expect(parsed).toEqual({
      dsn: 'https://abc123@o42.ingest.de.sentry.io/777',
      publicKey: 'abc123',
      projectId: '777',
      envelopeUrl: 'https://o42.ingest.de.sentry.io/api/777/envelope/',
    });

    const selfHosted = parseSentryDsn('https://abc123@sentry.example.com/sub/42', false);
    expect(selfHosted?.envelopeUrl).toBe('https://sentry.example.com/sub/api/42/envelope/');

    expect(parseSentryDsn('not-a-url', false)).toBeNull();
    expect(parseSentryDsn('', true)).toBeNull();
  });

  it('scrubs secrets, Redis URLs, headers, and room codes from text and extra payloads', () => {
    const raw =
      'Failed /api/rooms/ABCD?room=WXYZ with sessionToken=supersecret redis://user:pass@host:6379 Bearer abc.def.ghi';
    const scrubbed = scrubSensitiveText(raw);
    expect(scrubbed).not.toContain('ABCD');
    expect(scrubbed).not.toContain('WXYZ');
    expect(scrubbed).not.toContain('supersecret');
    expect(scrubbed).not.toContain('pass@host');
    expect(scrubbed).not.toContain('abc.def.ghi');
    expect(scrubbed).toContain('/api/rooms/[ROOM]');
    expect(scrubbed).toContain('?room=[ROOM]');

    const extra = scrubExtra({
      authorization: 'Bearer xyz',
      cookie: 'sid=123',
      sessionToken: 'tok-abc',
      note: 'roomCode=QWER',
    }) as Record<string, unknown>;
    expect(extra.authorization).toBe('[REDACTED]');
    expect(extra.cookie).toBe('[REDACTED]');
    expect(extra.sessionToken).toBe('[REDACTED]');
    expect(extra.note).toBe('roomCode=[REDACTED]');
  });

  it('stays disabled when SENTRY_DSN is unset and builds valid scrubbed envelopes when enabled', async () => {
    expect(initServerSentry(undefined)).toBe(false);
    expect(isServerSentryEnabled()).toBe(false);
    expect(await captureServerException(new Error('No-op'))).toBe(false);

    const target = parseSentryDsn('https://pub123@o1.ingest.sentry.io/555', false)!;
    const envelope = buildServerSentryEnvelope(
      new Error('Crash on /api/rooms/AB12 sessionToken=secret999'),
      target,
      { source: 'express', method: 'GET', path: '/api/rooms/AB12?room=AB12' },
      'production'
    );
    const lines = envelope.split('\n');
    expect(lines.length).toBe(3);
    const event = JSON.parse(lines[2]) as {
      platform: string;
      request: { url: string };
      exception: { values: Array<{ value: string }> };
    };
    expect(event.platform).toBe('node');
    expect(event.request.url).toBe('/api/rooms/[ROOM]');
    expect(event.exception.values[0].value).not.toContain('AB12');
    expect(event.exception.values[0].value).not.toContain('secret999');
  });

  it('samples traces according to tracesSampleRate', () => {
    expect(shouldSampleTrace(0, () => 0)).toBe(false);
    expect(shouldSampleTrace(1, () => 0.99)).toBe(true);
    expect(shouldSampleTrace(0.05, () => 0.01)).toBe(true);
    expect(shouldSampleTrace(0.05, () => 0.5)).toBe(false);
  });
});
