import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildClientSentryEnvelope,
  captureClientException,
  getClientTracesSampleRate,
  initClientSentry,
  parseClientSentryDsn,
  resetClientSentryForTests,
  scrubClientText,
} from './sentry';

describe('Client Sentry optional integration', () => {
  afterEach(() => {
    resetClientSentryForTests();
    vi.restoreAllMocks();
  });

  it('defaults tracesSampleRate to 0.05 and clamps invalid or out-of-range values', () => {
    expect(getClientTracesSampleRate(undefined)).toBe(0.05);
    expect(getClientTracesSampleRate('0.1')).toBe(0.1);
    expect(getClientTracesSampleRate('2.5')).toBe(1);
    expect(getClientTracesSampleRate('-1')).toBe(0);
    expect(getClientTracesSampleRate('not-a-number')).toBe(0.05);
  });

  it('parses valid public DSNs and embeds sentry_key query auth for CORS-friendly POSTs', () => {
    const parsed = parseClientSentryDsn('https://pubabc@o99.ingest.us.sentry.io/4321');
    expect(parsed).not.toBeNull();
    expect(parsed?.envelopeUrl).toContain('https://o99.ingest.us.sentry.io/api/4321/envelope/');
    expect(parsed?.envelopeUrl).toContain('sentry_key=pubabc');

    expect(parseClientSentryDsn('http://pub@o99.ingest.sentry.io/123')).toBeNull();
    expect(parseClientSentryDsn('')).toBeNull();
  });

  it('scrubs room codes, session tokens, and Bearer tokens from client messages and envelopes', () => {
    const cleaned = scrubClientText(
      'Join failed at /?room=ABCD with sessionToken=secret123 Bearer tok.123.xyz'
    );
    expect(cleaned).not.toContain('ABCD');
    expect(cleaned).not.toContain('secret123');
    expect(cleaned).not.toContain('tok.123.xyz');
    expect(cleaned).toContain('?room=[ROOM]');

    const target = parseClientSentryDsn('https://pubabc@o99.ingest.us.sentry.io/4321')!;
    const envelope = buildClientSentryEnvelope(
      new Error('Crash in roomCode=EFGH'),
      target,
      { source: 'ErrorBoundary', componentStack: '\n at PartyLobby (room=IJKL)' },
      0.05
    );
    const lines = envelope.split('\n');
    expect(lines.length).toBe(3);
    const payload = JSON.parse(lines[2]) as {
      exception: { values: Array<{ value: string }> };
      extra: { componentStack: string };
      tags: { traces_sample_rate: string };
    };
    expect(payload.exception.values[0].value).not.toContain('EFGH');
    expect(payload.extra.componentStack).not.toContain('IJKL');
    expect(payload.tags.traces_sample_rate).toBe('0.05');
  });

  it('stays a no-op when DSN is unset and deduplicates identical errors when enabled', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchSpy);

    expect(initClientSentry(undefined)).toBe(false);
    expect(await captureClientException(new Error('No DSN'))).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();

    expect(initClientSentry('https://pubabc@o99.ingest.us.sentry.io/4321')).toBe(true);
    expect(await captureClientException(new Error('Boom'), { source: 'ErrorBoundary' })).toBe(true);
    // Duplicate within dedupe window should be skipped
    expect(await captureClientException(new Error('Boom'), { source: 'ErrorBoundary' })).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    });
  });
});
