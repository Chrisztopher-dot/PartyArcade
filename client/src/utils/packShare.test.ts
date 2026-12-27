import { describe, expect, it } from 'vitest';
import {
  decodePackFromHash,
  encodePackToHash,
  isSixCharShareCode,
  normalizeShareablePack,
} from './packShare';

describe('packShare compressed URL hash utilities', () => {
  it('round-trips a custom SV/EN word pack through URL hash', async () => {
    const original = {
      title: 'Fredagsmys',
      language: 'sv' as const,
      kind: 'draw' as const,
      words: ['Tacos', 'Bastu', 'Fika', 'Kanelbulle', 'Älg', 'Sommar', 'Gitarr'],
    };
    const hash = await encodePackToHash(original);
    expect(hash.startsWith('#pack=')).toBe(true);

    const decoded = await decodePackFromHash(`https://partyarcade.app/${hash}`);
    expect(decoded).toEqual(original);
  });

  it('rejects prototype pollution and invalid payloads', async () => {
    const evil = JSON.parse('{"__proto__":{"polluted":true},"words":["test"]}');
    expect(normalizeShareablePack(evil)).toBeNull();
    expect(await decodePackFromHash('#pack=b1.not-valid-json')).toBeNull();
    expect(await decodePackFromHash('not-a-pack')).toBeNull();
  });

  it('round-trips a large 60-word custom pack without stream deadlock', async () => {
    const words = Array.from({ length: 60 }, (_, i) => `CustomWord-${i + 1}-ÅÄÖ`);
    const original = {
      title: 'Large Pack Test',
      language: 'sv' as const,
      kind: 'imposter' as const,
      words,
    };
    const hash = await encodePackToHash(original);
    const decoded = await decodePackFromHash(hash);
    expect(decoded).toEqual(original);
  });

  it('rejects oversized hash payloads before decoding', async () => {
    const huge = `#pack=b1.${'A'.repeat(25_000)}`;
    expect(await decodePackFromHash(huge)).toBeNull();
  });

  it('recognizes valid 6-char share codes', () => {
    expect(isSixCharShareCode('AB23CD')).toBe(true);
    expect(isSixCharShareCode('abc123')).toBe(true);
    expect(isSixCharShareCode('AB12')).toBe(false);
    expect(isSixCharShareCode('AB12!@')).toBe(false);
  });
});
