import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildChallengeUrl,
  encodeChallengeParam,
  getDailyGhost,
  parseChallengeParam,
  saveDailyGhostIfBest,
} from './challengeReplay';

describe('Ghost Mode / Daily Challenge replay helpers', () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('saves only higher Daily Challenge scores and blocks prototype pollution', () => {
    const first = saveDailyGhostIfBest({
      game: '2048',
      seed: '2026-12-25',
      score: 1200,
      dateKey: '2026-12-25',
      meta: { maxTile: 128, moves: 90 },
      savedAt: 1000,
    });
    expect(first.saved).toBe(true);

    const lower = saveDailyGhostIfBest({
      game: '2048',
      seed: '2026-12-25',
      score: 800,
      dateKey: '2026-12-25',
      meta: { maxTile: 64, moves: 50 },
      savedAt: 2000,
    });
    expect(lower.saved).toBe(false);
    expect(getDailyGhost('2048', '2026-12-25')?.score).toBe(1200);

    // Inject malicious __proto__ in raw storage
    store.set(
      'partyarcade:ghost:breaker:2026-12-25',
      '{"__proto__":{"polluted":true},"game":"breaker","seed":"2026-12-25","score":5000,"dateKey":"2026-12-25","meta":{"level":3},"savedAt":1}'
    );
    const loaded = getDailyGhost('breaker', '2026-12-25');
    expect(loaded?.score).toBe(5000);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('encodes and parses ?challenge= links safely', () => {
    const url = buildChallengeUrl(
      {
        game: 'breaker',
        seed: '2026-12-25',
        score: 18450,
        dateKey: '2026-12-25',
        meta: { level: 4 },
        savedAt: 1,
      },
      'https://partyarcade.app'
    );
    expect(url).toContain('?game=breaker&challenge=breaker%3A2026-12-25%3A18450%3A4');
    expect(
      parseChallengeParam(
        encodeChallengeParam({
          game: '2048',
          seed: '2026-12-25',
          score: 4096,
          dateKey: '2026-12-25',
          meta: { maxTile: 512 },
          savedAt: 1,
        })
      )
    ).toEqual({
      game: '2048',
      seed: '2026-12-25',
      targetScore: 4096,
      extra: 512,
    });

    expect(parseChallengeParam('evil:seed:1:1')).toBeNull();
    expect(parseChallengeParam('2048:bad!seed:100:64')).toBeNull();
  });
});
