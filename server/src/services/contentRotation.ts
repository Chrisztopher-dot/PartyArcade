import crypto from 'node:crypto';
import { DRAW_WORDS, IMPOSTER_WORDS } from '../data/wordLists.js';
import { redisStore } from '../redisClient.js';
import type { Language } from '../types.js';

const SEEN_TTL_SECONDS = 7 * 24 * 60 * 60; // Remember seen items for 7 days

function hashKey(input: string): string {
  return crypto.createHash('sha256').update(input.trim().toLowerCase()).digest('hex').slice(0, 12);
}

async function getSeenList(key: string): Promise<string[]> {
  const raw = await redisStore.get(key);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

async function saveSeenList(key: string, items: string[], maxKeep = 500): Promise<void> {
  const deduped = Array.from(new Set(items)).slice(-maxKeep);
  await redisStore.set(key, JSON.stringify(deduped), SEEN_TTL_SECONDS);
}

/**
 * Selects up to `amount` unseen items from `pool` for a given scope (e.g. room or language).
 * If fewer than `amount` unseen items remain, resets the cycle cleanly so games never stall.
 */
export async function pickFreshItems<T>(params: {
  scopeKey: string;
  pool: T[];
  getId: (item: T) => string;
  amount: number;
}): Promise<{ items: T[]; cycled: boolean }> {
  const { scopeKey, pool, getId, amount } = params;
  if (pool.length === 0) return { items: [], cycled: false };

  const seenIds = await getSeenList(scopeKey);
  const seenSet = new Set(seenIds);

  let unseen = pool.filter((item) => !seenSet.has(getId(item)));
  let cycled = false;

  if (unseen.length < amount) {
    // Enough of the pool has been played — start a fresh rotation cycle
    // Keep only the very last few IDs excluded to avoid immediate back-to-back repeats
    const recentTail = new Set(seenIds.slice(-Math.min(amount, Math.floor(pool.length / 2))));
    unseen = pool.filter((item) => !recentTail.has(getId(item)));
    if (unseen.length < amount) {
      unseen = [...pool];
    }
    cycled = true;
  }

  // Fisher-Yates shuffle on unseen items using crypto randomness
  const shuffled = [...unseen];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  const picked = shuffled.slice(0, Math.min(amount, shuffled.length));
  const nextSeen = cycled
    ? picked.map(getId)
    : [...seenIds, ...picked.map(getId)];

  await saveSeenList(scopeKey, nextSeen);
  return { items: picked, cycled };
}

export async function getSeenTriviaIds(roomCode: string, language: Language): Promise<Set<string>> {
  const ids = await getSeenList(`seen:trivia:${roomCode.toUpperCase()}:${language}`);
  return new Set(ids);
}

export async function recordSeenTriviaIds(
  roomCode: string,
  language: Language,
  ids: string[],
  maxKeep = 200
): Promise<void> {
  const key = `seen:trivia:${roomCode.toUpperCase()}:${language}`;
  const current = await getSeenList(key);
  await saveSeenList(key, [...current, ...ids], maxKeep);
}

export async function resetSeenTriviaIds(
  roomCode: string,
  language: Language,
  ids: string[],
  maxKeep = 200
): Promise<void> {
  const key = `seen:trivia:${roomCode.toUpperCase()}:${language}`;
  await saveSeenList(key, ids, maxKeep);
}

export function buildQuestionFingerprint(questionText: string): string {
  return `q-${hashKey(questionText)}`;
}

export async function pickFreshImposterWord(
  roomCode: string,
  language: Language,
  extraWords: Array<{ category: string; word: string }> = []
): Promise<{ category: string; word: string }> {
  const base = IMPOSTER_WORDS[language].flatMap((c) =>
    c.words.map((word) => ({ category: c.category, word }))
  );
  const pool = [...base, ...extraWords];
  const { items } = await pickFreshItems({
    scopeKey: `seen:imposter:${roomCode.toUpperCase()}:${language}`,
    pool,
    getId: (item) => `${item.category}:${item.word}`.toLowerCase(),
    amount: 1,
  });
  return items[0];
}

export async function pickFreshDrawWord(
  roomCode: string,
  language: Language,
  extraWords: Array<{ category: string; word: string }> = []
): Promise<{ category: string; word: string }> {
  const base = DRAW_WORDS[language].flatMap((c) =>
    c.words.map((word) => ({ category: c.category, word }))
  );
  const pool = [...base, ...extraWords];
  const { items } = await pickFreshItems({
    scopeKey: `seen:draw:${roomCode.toUpperCase()}:${language}`,
    pool,
    getId: (item) => `${item.category}:${item.word}`.toLowerCase(),
    amount: 1,
  });
  return items[0];
}

/** Pick an unseen word from a flat list (pure helper for unit tests). */
export function selectFreshFromPool<T>(
  pool: T[],
  seenIds: string[],
  getId: (item: T) => string,
  amount: number,
  rng: () => number = Math.random
): { items: T[]; nextSeenIds: string[]; cycled: boolean } {
  if (pool.length === 0) return { items: [], nextSeenIds: seenIds, cycled: false };
  const seenSet = new Set(seenIds);
  let unseen = pool.filter((item) => !seenSet.has(getId(item)));
  let cycled = false;

  if (unseen.length < amount) {
    unseen = [...pool];
    cycled = true;
  }

  const shuffled = [...unseen];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  const picked = shuffled.slice(0, Math.min(amount, shuffled.length));
  const nextSeenIds = cycled ? picked.map(getId) : [...seenIds, ...picked.map(getId)];
  return { items: picked, nextSeenIds, cycled };
}
