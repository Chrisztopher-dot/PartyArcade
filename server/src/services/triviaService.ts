import { config } from '../config.js';
import { getLocalQuestions } from '../data/triviaBank.js';
import { logger } from '../logger.js';
import { redisStore } from '../redisClient.js';
import { OpenTdbResponseSchema, sanitizeText } from '../schemas.js';
import type { Language, TriviaCategory, TriviaDifficulty, TriviaQuestion } from '../types.js';
import { getRemoteContentPack } from './contentPackService.js';
import {
  buildQuestionFingerprint,
  getSeenTriviaIds,
  recordSeenTriviaIds,
} from './contentRotation.js';

const OPENTDB_CATEGORY_MAP: Partial<Record<TriviaCategory, number>> = {
  general: 9,
  science: 17,
  history: 23,
  geography: 22,
  entertainment: 11,
  sports: 21,
  culture: 25,
};

const MAX_POOL_SIZE = 150;
const FETCH_BATCH_SIZE = 25;

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&eacute;/g, 'é')
    .replace(/&Eacute;/g, 'É')
    .replace(/&uuml;/g, 'ü')
    .replace(/&ouml;/g, 'ö')
    .replace(/&auml;/g, 'ä')
    .replace(/&aring;/g, 'å')
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&lsquo;|&rsquo;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    });
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Merge & deduplicate trivia pools by normalized question fingerprint. */
export function mergeQuestionPools(
  existing: TriviaQuestion[],
  incoming: TriviaQuestion[],
  maxSize = MAX_POOL_SIZE
): TriviaQuestion[] {
  const seen = new Set<string>();
  const merged: TriviaQuestion[] = [];
  for (const q of [...incoming, ...existing]) {
    const fp = buildQuestionFingerprint(q.question);
    if (seen.has(fp)) continue;
    seen.add(fp);
    merged.push(q);
    if (merged.length >= maxSize) break;
  }
  return merged;
}

export interface FetchTriviaResult {
  questions: TriviaQuestion[];
  source: 'local' | 'api' | 'cache';
}

async function fetchOpenTdbBatch(
  category: TriviaCategory,
  difficulty: TriviaDifficulty,
  batchSize = FETCH_BATCH_SIZE
): Promise<TriviaQuestion[] | null> {
  const apiBase = config.triviaApiUrl;
  try {
    const url = new URL(apiBase);
    const isLocalHttp =
      url.protocol === 'http:' &&
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1') &&
      !config.isProd;
    if (url.protocol !== 'https:' && !isLocalHttp) {
      throw new Error('Blocked unsafe TRIVIA_API_URL protocol (HTTPS required)');
    }

    url.searchParams.set('amount', String(batchSize));
    url.searchParams.set('type', 'multiple');
    const apiCat = OPENTDB_CATEGORY_MAP[category];
    if (apiCat) url.searchParams.set('category', String(apiCat));
    if (difficulty !== 'any') url.searchParams.set('difficulty', difficulty);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timeout);

    if (!res.ok) {
      throw new Error(`Trivia API HTTP ${res.status}`);
    }

    const raw = await res.json();
    const validated = OpenTdbResponseSchema.safeParse(raw);
    if (!validated.success || validated.data.response_code !== 0 || validated.data.results.length === 0) {
      return null;
    }

    return validated.data.results.map((item) => {
      const questionText = sanitizeText(decodeHtmlEntities(item.question), 280);
      const correct = sanitizeText(decodeHtmlEntities(item.correct_answer), 120);
      const incorrect = item.incorrect_answers
        .slice(0, 3)
        .map((ans) => sanitizeText(decodeHtmlEntities(ans), 120));
      const options = shuffle([correct, ...incorrect]);
      return {
        id: buildQuestionFingerprint(questionText),
        category: sanitizeText(decodeHtmlEntities(item.category), 80),
        difficulty: item.difficulty,
        question: questionText,
        options,
        correctIndex: options.indexOf(correct),
        source: 'api' as const,
      };
    });
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err), category, difficulty },
      'External Trivia API failed — using cached/local rotation pool'
    );
    return null;
  }
}

/**
 * Fetches fresh, non-repeating trivia questions with:
 * 1. Rolling Redis pool (up to 150 unique questions) merged from Open Trivia DB (EN)
 * 2. Optional remote content packs (CONTENT_FEED_URL) for both SV & EN
 * 3. Per-room anti-repetition history stored in Redis (7-day TTL)
 * 4. Automatic fallback to curated local JSON banks
 */
export async function fetchTriviaQuestions(
  language: Language,
  amount: number,
  category: TriviaCategory = 'any',
  difficulty: TriviaDifficulty = 'any',
  roomCode?: string
): Promise<FetchTriviaResult> {
  const remotePack = await getRemoteContentPack();
  const seenIds = roomCode ? await getSeenTriviaIds(roomCode, language) : new Set<string>();

  const pickWithoutRepeats = (pool: TriviaQuestion[]): TriviaQuestion[] => {
    const unseen = pool.filter((q) => !seenIds.has(buildQuestionFingerprint(q.question)));
    const sourcePool = unseen.length >= amount ? unseen : pool;
    return shuffle(sourcePool).slice(0, amount);
  };

  // Swedish rooms: merge local curated Swedish bank + optional remote SV content pack
  if (language === 'sv') {
    const localPool = getLocalQuestions('sv', 100, category, difficulty);
    const remoteSv = remotePack.trivia.sv.filter(
      (q) =>
        (category === 'any' || q.category.toLowerCase() === category) &&
        (difficulty === 'any' || q.difficulty === difficulty)
    );
    const combined = mergeQuestionPools(localPool, remoteSv);
    const picked = pickWithoutRepeats(combined);
    if (roomCode) {
      await recordSeenTriviaIds(
        roomCode,
        language,
        picked.map((q) => buildQuestionFingerprint(q.question))
      );
    }
    return {
      questions: picked,
      source: picked.some((q) => q.source === 'api') ? 'api' : 'local',
    };
  }

  // English rooms: rolling Redis pool refreshed automatically when unseen questions run low
  const cacheKey = `trivia:pool:en:${category}:${difficulty}`;
  const cacheTtl = config.triviaCacheTtlSeconds;

  let cachedPool: TriviaQuestion[] = [];
  const rawCached = await redisStore.get(cacheKey);
  if (rawCached) {
    try {
      const parsed = JSON.parse(rawCached);
      if (Array.isArray(parsed)) cachedPool = parsed as TriviaQuestion[];
    } catch {
      await redisStore.del(cacheKey);
    }
  }

  const unseenInCache = cachedPool.filter((q) => !seenIds.has(buildQuestionFingerprint(q.question)));
  let dataSource: 'local' | 'api' | 'cache' = cachedPool.length > 0 ? 'cache' : 'local';

  // Fetch a fresh batch from OpenTDB whenever cache is empty OR unseen questions run low
  if (unseenInCache.length < amount * 2) {
    const freshBatch = await fetchOpenTdbBatch(category, difficulty, Math.max(amount * 3, FETCH_BATCH_SIZE));
    if (freshBatch && freshBatch.length > 0) {
      cachedPool = mergeQuestionPools(
        cachedPool.map((q) => ({ ...q, source: 'cache' as const })),
        freshBatch
      );
      await redisStore.set(cacheKey, JSON.stringify(cachedPool), cacheTtl);
      dataSource = 'api';
      logger.info(
        { poolSize: cachedPool.length, added: freshBatch.length, category, difficulty },
        'Updated rolling OpenTDB trivia pool'
      );
    }
  }

  // Merge remote EN pack + cached API pool + local EN fallback
  const localEn = getLocalQuestions('en', 100, category, difficulty);
  const remoteEn = remotePack.trivia.en;
  const fullPool = mergeQuestionPools(
    mergeQuestionPools(localEn, remoteEn),
    cachedPool
  );

  const picked = pickWithoutRepeats(fullPool).map((q) => ({
    ...q,
    source: q.source === 'api' && dataSource === 'cache' ? ('cache' as const) : q.source,
  }));

  if (roomCode) {
    await recordSeenTriviaIds(
      roomCode,
      language,
      picked.map((q) => buildQuestionFingerprint(q.question))
    );
  }

  return {
    questions: picked,
    source: dataSource,
  };
}
