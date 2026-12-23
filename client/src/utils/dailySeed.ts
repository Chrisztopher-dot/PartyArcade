/**
 * Deterministic daily seed utilities so every player receives the exact same
 * Daily Challenge Word Puzzle and 2048 starting board on a given UTC date.
 */

export function getTodayKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** FNV-1a 32-bit string hash -> unsigned uint32 seed. */
export function hashSeed(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Mulberry32 deterministic PRNG returning floats in [0, 1). */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getDailyRng(namespace: string, date: Date = new Date()): () => number {
  return createSeededRng(hashSeed(`${namespace}:${getTodayKey(date)}`));
}

export function pickDailyIndex(listLength: number, namespace: string, date: Date = new Date()): number {
  if (listLength <= 0) return 0;
  const rng = getDailyRng(namespace, date);
  return Math.floor(rng() * listLength);
}
