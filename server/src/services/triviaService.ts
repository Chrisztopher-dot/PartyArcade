import { config } from '../config.js';
import { getLocalQuestions } from '../data/triviaBank.js';
import { logger } from '../logger.js';
import { redisStore } from '../redisClient.js';
import { OpenTdbResponseSchema, sanitizeText } from '../schemas.js';
import type { Language, TriviaCategory, TriviaDifficulty, TriviaQuestion } from '../types.js';
import { assertSafeExternalUrl, readBoundedJson } from '../utils/safeFetch.js';
import { getRemoteContentPack } from './contentPackService.js';
import {
  buildQuestionFingerprint,
  getSeenTriviaIds,
  recordSeenTriviaIds,
  resetSeenTriviaIds,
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

const NAMED_HTML_ENTITIES: Record<string, string> = {
  quot: '"',
  apos: "'",
  amp: '&',
  lt: '<',
  gt: '>',
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  deg: '°',
  shy: '',
  pi: 'π',
  sup2: '²',
  sup3: '³',
  ldquo: '"',
  rdquo: '"',
  lsquo: "'",
  rsquo: "'",
  eacute: 'é',
  Eacute: 'É',
  aacute: 'á',
  Aacute: 'Á',
  iacute: 'í',
  Iacute: 'Í',
  oacute: 'ó',
  Oacute: 'Ó',
  uacute: 'ú',
  Uacute: 'Ú',
  ntilde: 'ñ',
  Ntilde: 'Ñ',
  uuml: 'ü',
  Uuml: 'Ü',
  ouml: 'ö',
  Ouml: 'Ö',
  auml: 'ä',
  Auml: 'Ä',
  aring: 'å',
  Aring: 'Å',
};

/** Single-pass HTML entity decoder (handles named, decimal & hex entities without double-unescaping &amp;). */
export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|([a-zA-Z0-9]+));/g, (match, hex, dec, named) => {
    if (hex) {
      const n = Number.parseInt(hex, 16);
      return n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    }
    if (dec) {
      const n = Number.parseInt(dec, 10);
      return n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    }
    return Object.prototype.hasOwnProperty.call(NAMED_HTML_ENTITIES, named) ? NAMED_HTML_ENTITIES[named] : match;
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
    assertSafeExternalUrl(url, config.isProd, 'TRIVIA_API_URL');

    url.searchParams.set('amount', String(batchSize));
    url.searchParams.set('type', 'multiple');
    const apiCat = OPENTDB_CATEGORY_MAP[category];
    if (apiCat) url.searchParams.set('category', String(apiCat));
    if (difficulty !== 'any') url.searchParams.set('difficulty', difficulty);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    let raw: unknown;
    try {
      const res = await fetch(url.toString(), {
        redirect: 'error',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        throw new Error(`Trivia API HTTP ${res.status}`);
      }
      raw = await readBoundedJson(res, 256 * 1024);
    } finally {
      clearTimeout(timeout);
    }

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

  const pickWithoutRepeats = (
    primaryPool: TriviaQuestion[],
    fallbackPool: TriviaQuestion[] = []
  ): { items: TriviaQuestion[]; cycled: boolean } => {
    const unseenPrimary = primaryPool.filter((q) => !seenIds.has(buildQuestionFingerprint(q.question)));
    let cycled = false;
    let picked: TriviaQuestion[];

    if (unseenPrimary.length >= amount) {
      picked = shuffle(unseenPrimary).slice(0, amount);
    } else if (primaryPool.length >= amount) {
      // Enough exact matches exist in total — prefer unseen first, then cycle within exact matches
      const unseenFps = new Set(unseenPrimary.map((q) => buildQuestionFingerprint(q.question)));
      const seenPrimary = shuffle(
        primaryPool.filter((q) => !unseenFps.has(buildQuestionFingerprint(q.question)))
      );
      picked = [...shuffle(unseenPrimary), ...seenPrimary].slice(0, amount);
      cycled = true;
    } else {
      // Fewer exact matches exist than requested — keep ALL exact matches and fill ONLY the deficit from fallback
      const exactPicked = shuffle(primaryPool);
      const exactFps = new Set(exactPicked.map((q) => buildQuestionFingerprint(q.question)));
      const remainingFallback = fallbackPool.filter(
        (q) => !exactFps.has(buildQuestionFingerprint(q.question))
      );
      const unseenFallback = remainingFallback.filter(
        (q) => !seenIds.has(buildQuestionFingerprint(q.question))
      );
      const deficit = amount - exactPicked.length;
      const fillPool = unseenFallback.length >= deficit ? unseenFallback : remainingFallback;
      if (unseenFallback.length < deficit) cycled = true;
      picked = [...exactPicked, ...shuffle(fillPool).slice(0, deficit)];
    }

    return { items: picked, cycled };
  };

  const persistSeen = async (picked: TriviaQuestion[], cycled: boolean) => {
    if (!roomCode) return;
    const fps = picked.map((q) => buildQuestionFingerprint(q.question));
    if (cycled) {
      await resetSeenTriviaIds(roomCode, language, fps);
    } else {
      await recordSeenTriviaIds(roomCode, language, fps);
    }
  };

  // Swedish rooms: strictly prefer category/difficulty matches before broadening
  if (language === 'sv') {
    const exactLocal = getLocalQuestions('sv', 100, category, difficulty, false);
    const exactRemote = remotePack.trivia.sv.filter(
      (q) =>
        (category === 'any' || q.category.toLowerCase() === category) &&
        (difficulty === 'any' || q.difficulty === difficulty)
    );
    const exactCombined = mergeQuestionPools(exactLocal, exactRemote);
    const broadenedFallback =
      exactCombined.length < amount
        ? mergeQuestionPools(
            getLocalQuestions('sv', 100, category, 'any', false),
            getLocalQuestions('sv', 100, 'any', 'any', false)
          )
        : [];
    const { items: picked, cycled } = pickWithoutRepeats(exactCombined, broadenedFallback);
    await persistSeen(picked, cycled);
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
  let fetchedFresh = false;

  // Fetch a fresh batch from OpenTDB whenever cache is empty OR unseen questions run low
  if (unseenInCache.length < amount * 2) {
    const freshBatch = await fetchOpenTdbBatch(category, difficulty, Math.max(amount * 3, FETCH_BATCH_SIZE));
    if (freshBatch && freshBatch.length > 0) {
      cachedPool = mergeQuestionPools(
        cachedPool.map((q) => ({ ...q, source: 'cache' as const })),
        freshBatch
      );
      await redisStore.set(cacheKey, JSON.stringify(cachedPool), cacheTtl);
      fetchedFresh = true;
      logger.info(
        { poolSize: cachedPool.length, added: freshBatch.length, category, difficulty },
        'Updated rolling OpenTDB trivia pool'
      );
    }
  }

  // Strictly match category/difficulty across OpenTDB cache + remote EN pack + exact local EN bank
  const exactLocalEn = getLocalQuestions('en', 100, category, difficulty, false);
  const exactRemoteEn = remotePack.trivia.en.filter(
    (q) =>
      (category === 'any' || q.category.toLowerCase() === category) &&
      (difficulty === 'any' || q.difficulty === difficulty)
  );
  const exactPool = mergeQuestionPools(
    mergeQuestionPools(exactLocalEn, exactRemoteEn),
    cachedPool
  );
  const broadenedEn =
    exactPool.length < amount
      ? mergeQuestionPools(
          getLocalQuestions('en', 100, category, 'any', false),
          getLocalQuestions('en', 100, 'any', 'any', false)
        )
      : [];

  const { items: rawPicked, cycled } = pickWithoutRepeats(exactPool, broadenedEn);
  const picked = rawPicked.map((q) => ({
    ...q,
    source: q.source === 'api' && !fetchedFresh ? ('cache' as const) : q.source,
  }));

  await persistSeen(picked, cycled);

  const resolvedSource: 'local' | 'api' | 'cache' = picked.some((q) => q.source === 'api')
    ? 'api'
    : picked.some((q) => q.source === 'cache')
      ? 'cache'
      : 'local';

  return {
    questions: picked,
    source: resolvedSource,
  };
}
