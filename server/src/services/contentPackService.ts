import { z } from 'zod';
import { config } from '../config.js';
import { ENGLISH_TRIVIA_BANK, SWEDISH_TRIVIA_BANK } from '../data/triviaBank.js';
import { DRAW_WORDS, IMPOSTER_WORDS } from '../data/wordLists.js';
import { logger } from '../logger.js';
import { redisStore } from '../redisClient.js';
import { sanitizeText } from '../schemas.js';
import type { Language, TriviaQuestion } from '../types.js';
import { readBoundedJson } from '../utils/safeFetch.js';

const FEED_CACHE_KEY = 'content:remotePack';
const FEED_TTL_SECONDS = 6 * 60 * 60; // Refresh every 6 hours
const FEED_FAILURE_TTL_SECONDS = 60; // Negative-cache outages briefly so rounds never stall 4s each

const cleanString = (minLen: number, maxLen: number) =>
  z
    .string()
    .transform((s) => sanitizeText(s, maxLen))
    .refine((s) => s.length >= minLen, `Must be at least ${minLen} characters`);

const RemoteQuestionSchema = z.object({
  id: cleanString(1, 48),
  language: z.enum(['sv', 'en']),
  category: cleanString(1, 60),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
  question: cleanString(5, 280),
  options: z.array(cleanString(1, 120)).length(4),
  correctIndex: z.number().int().min(0).max(3),
});

const RemoteWordSchema = z.object({
  language: z.enum(['sv', 'en']),
  category: cleanString(1, 60),
  word: cleanString(2, 40),
});

export const RemoteContentPackSchema = z.object({
  version: cleanString(1, 32),
  updatedAt: z.string().optional(),
  trivia: z.array(RemoteQuestionSchema).max(500).default([]),
  imposterWords: z.array(RemoteWordSchema).max(500).default([]),
  drawWords: z.array(RemoteWordSchema).max(500).default([]),
});

export interface LoadedContentPack {
  version: string;
  updatedAt: string | null;
  trivia: Record<Language, TriviaQuestion[]>;
  imposterWords: Record<Language, Array<{ category: string; word: string }>>;
  drawWords: Record<Language, Array<{ category: string; word: string }>>;
}

function emptyPack(): LoadedContentPack {
  return {
    version: 'local',
    updatedAt: null,
    trivia: { sv: [], en: [] },
    imposterWords: { sv: [], en: [] },
    drawWords: { sv: [], en: [] },
  };
}

export function normalizeRemotePack(raw: unknown): LoadedContentPack | null {
  const parsed = RemoteContentPackSchema.safeParse(raw);
  if (!parsed.success) return null;

  const pack = emptyPack();
  pack.version = sanitizeText(parsed.data.version, 32);
  pack.updatedAt = parsed.data.updatedAt ?? new Date().toISOString();

  for (const q of parsed.data.trivia) {
    pack.trivia[q.language].push({
      id: `pack-${sanitizeText(q.id, 48)}`,
      category: sanitizeText(q.category, 60),
      difficulty: q.difficulty,
      question: sanitizeText(q.question, 280),
      options: q.options.map((o) => sanitizeText(o, 120)),
      correctIndex: q.correctIndex,
      source: 'api',
    });
  }

  for (const w of parsed.data.imposterWords) {
    pack.imposterWords[w.language].push({
      category: sanitizeText(w.category, 60),
      word: sanitizeText(w.word, 40),
    });
  }

  for (const w of parsed.data.drawWords) {
    pack.drawWords[w.language].push({
      category: sanitizeText(w.category, 60),
      word: sanitizeText(w.word, 40),
    });
  }

  return pack;
}

/**
 * Loads optional remote content packs (CONTENT_FEED_URL) so new trivia questions,
 * Imposter words, and Draw & Guess words roll out automatically over time without
 * redeploying the app. Validated with Zod, sanitized, and cached in Redis (6h TTL).
 */
export async function getRemoteContentPack(): Promise<LoadedContentPack> {
  const feedUrl = config.contentFeedUrl;
  if (!feedUrl) return emptyPack();

  const cached = await redisStore.get(FEED_CACHE_KEY);
  if (cached) {
    try {
      return JSON.parse(cached) as LoadedContentPack;
    } catch {
      await redisStore.del(FEED_CACHE_KEY);
    }
  }

  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const controller = new AbortController();
    timeout = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(feedUrl, {
      redirect: 'error',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
      throw new Error(`Feed HTTP ${res.status}`);
    }

    const raw = await readBoundedJson(res, 512 * 1024);
    const normalized = normalizeRemotePack(raw);
    if (!normalized) {
      logger.warn('Remote content feed failed Zod validation — ignoring');
      await redisStore.set(FEED_CACHE_KEY, JSON.stringify(emptyPack()), FEED_FAILURE_TTL_SECONDS);
      return emptyPack();
    }

    await redisStore.set(FEED_CACHE_KEY, JSON.stringify(normalized), FEED_TTL_SECONDS);
    logger.info(
      {
        version: normalized.version,
        triviaSv: normalized.trivia.sv.length,
        triviaEn: normalized.trivia.en.length,
        imposterSv: normalized.imposterWords.sv.length,
        drawSv: normalized.drawWords.sv.length,
      },
      'Refreshed remote content pack'
    );
    return normalized;
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : 'feed_error' },
      'Could not fetch remote content feed — continuing with local + API pools'
    );
    await redisStore.set(FEED_CACHE_KEY, JSON.stringify(emptyPack()), FEED_FAILURE_TTL_SECONDS);
    return emptyPack();
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export async function getContentStatus() {
  const remote = await getRemoteContentPack();
  const countWords = (map: Record<Language, Array<{ words: string[] }>>, lang: Language) =>
    map[lang].reduce((acc, c) => acc + c.words.length, 0);

  return {
    remotePackVersion: remote.version,
    remoteUpdatedAt: remote.updatedAt,
    remoteFeedConfigured: Boolean(config.contentFeedUrl),
    llmConfigured: config.hasLlmKey,
    triviaPool: {
      sv: SWEDISH_TRIVIA_BANK.length + remote.trivia.sv.length,
      en: ENGLISH_TRIVIA_BANK.length + remote.trivia.en.length,
    },
    imposterWords: {
      sv: countWords(IMPOSTER_WORDS, 'sv') + remote.imposterWords.sv.length,
      en: countWords(IMPOSTER_WORDS, 'en') + remote.imposterWords.en.length,
    },
    drawWords: {
      sv: countWords(DRAW_WORDS, 'sv') + remote.drawWords.sv.length,
      en: countWords(DRAW_WORDS, 'en') + remote.drawWords.en.length,
    },
  };
}
