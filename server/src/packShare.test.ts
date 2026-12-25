import { describe, expect, it } from 'vitest';
import { ShareCodeSchema, SharePackSchema } from './schemas.js';
import { createSharedPack, getSharedPack } from './services/customPackService.js';

describe('Shareable custom theme packs (Redis/in-memory store)', () => {
  it('validates share code and pack payload schemas strictly', () => {
    expect(ShareCodeSchema.parse('ab23cd')).toBe('AB23CD');
    expect(ShareCodeSchema.safeParse('12345').success).toBe(false);
    expect(SharePackSchema.safeParse({ language: 'sv', kind: 'draw', words: [] }).success).toBe(false);
    expect(
      SharePackSchema.safeParse({
        title: '  Retro 90s  ',
        language: 'en',
        kind: 'imposter',
        words: ['Cassette', 'Tamagotchi'],
      }).success
    ).toBe(true);
  });

  it('creates and retrieves a pack by 6-char CSPRNG code with TTL', async () => {
    const stored = await createSharedPack({
      title: 'Svensk Fika',
      language: 'sv',
      kind: 'draw',
      words: ['Kanelbulle', 'Dammsugare', 'Prinsesstårta'],
    });
    expect(stored.code).toMatch(/^[A-Z0-9]{6}$/);
    expect(stored.expiresInSeconds).toBe(7 * 24 * 60 * 60);

    const fetched = await getSharedPack(stored.code.toLowerCase());
    expect(fetched?.words).toEqual(['Kanelbulle', 'Dammsugare', 'Prinsesstårta']);
    expect(fetched?.title).toBe('Svensk Fika');
  });
});
