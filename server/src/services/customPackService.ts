import { z } from 'zod';
import { config } from '../config.js';
import { logger } from '../logger.js';
import { redisStore } from '../redisClient.js';
import { sanitizeText } from '../schemas.js';
import type { Language, TriviaQuestion } from '../types.js';

const CACHE_TTL_SECONDS = 24 * 60 * 60;
const CUSTOM_TRIVIA_PREFIX = 'room:customTrivia:';
const CUSTOM_WORDS_PREFIX = 'room:customWords:';

const LlmWordsSchema = z.object({
  words: z.array(z.string().min(2).max(40)).min(1).max(30),
});

const LlmTriviaSchema = z.object({
  questions: z
    .array(
      z.object({
        category: z.string().min(1).max(40).default('general'),
        difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
        question: z.string().min(5).max(240),
        options: z.array(z.string().min(1).max(100)).length(4),
        correctIndex: z.number().int().min(0).max(3),
      })
    )
    .min(1)
    .max(20),
});

export interface GeneratedPackResult {
  ok: boolean;
  error?: string;
  cached?: boolean;
  topic?: string;
  kind?: 'trivia' | 'imposter' | 'draw';
  words?: string[];
  questions?: TriviaQuestion[];
}

export async function saveRoomCustomTrivia(roomCode: string, questions: TriviaQuestion[]): Promise<void> {
  await redisStore.set(`${CUSTOM_TRIVIA_PREFIX}${roomCode.toUpperCase()}`, JSON.stringify(questions), 7200);
}

export async function getRoomCustomTrivia(roomCode: string): Promise<TriviaQuestion[]> {
  const raw = await redisStore.get(`${CUSTOM_TRIVIA_PREFIX}${roomCode.toUpperCase()}`);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as TriviaQuestion[];
  } catch {
    return [];
  }
}

export async function saveRoomCustomWords(roomCode: string, kind: 'imposter' | 'draw', words: string[]): Promise<void> {
  await redisStore.set(`${CUSTOM_WORDS_PREFIX}${kind}:${roomCode.toUpperCase()}`, JSON.stringify(words), 7200);
}

export async function getRoomCustomWords(roomCode: string, kind: 'imposter' | 'draw'): Promise<string[]> {
  const raw = await redisStore.get(`${CUSTOM_WORDS_PREFIX}${kind}:${roomCode.toUpperCase()}`);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as string[];
  } catch {
    return [];
  }
}

function getSafeLlmUrl(): string {
  const rawUrl = process.env.LLM_API_URL || 'https://api.openai.com/v1/chat/completions';
  const parsed = new URL(rawUrl);
  const allowLocalHttp =
    !config.isProd &&
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  if (parsed.protocol !== 'https:' && !allowLocalHttp) {
    throw new Error('LLM_API_URL must use HTTPS');
  }
  return parsed.toString();
}

/**
 * Generates optional themed Swedish/English Trivia or Word packs using the
 * server-only LLM_API_KEY (OpenAI-compatible chat completions endpoint).
 * Results are Zod-validated, sanitized, and cached in Redis for 24h.
 */
export async function generateThemedPack(params: {
  topic: string;
  language: Language;
  kind: 'trivia' | 'imposter' | 'draw';
  amount: number;
  roomCode?: string;
}): Promise<GeneratedPackResult> {
  const apiKey = process.env.LLM_API_KEY?.trim();
  if (!apiKey) {
    return { ok: false, error: 'LLM_NOT_CONFIGURED' };
  }

  const normalizedTopic = sanitizeText(params.topic, 80);
  const cacheKey = `llmPack:${params.kind}:${params.language}:${params.amount}:${normalizedTopic.toLowerCase()}`;

  const cached = await redisStore.get(cacheKey);
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as GeneratedPackResult;
      if (params.roomCode && parsed.questions) {
        await saveRoomCustomTrivia(params.roomCode, parsed.questions);
      }
      if (params.roomCode && parsed.words && params.kind !== 'trivia') {
        await saveRoomCustomWords(params.roomCode, params.kind, parsed.words);
      }
      return { ...parsed, cached: true };
    } catch {
      await redisStore.del(cacheKey);
    }
  }

  const langLabel = params.language === 'sv' ? 'Swedish' : 'English';
  const systemPrompt =
    'You generate clean, family-friendly party game content. Respond strictly with valid JSON only, no markdown fences.';
  const userPrompt =
    params.kind === 'trivia'
      ? `Generate ${params.amount} fun multiple-choice trivia questions in ${langLabel} about "${normalizedTopic}". Format: {"questions":[{"category":"general","difficulty":"easy|medium|hard","question":"...","options":["...","...","...","..."],"correctIndex":0}]}`
      : `Generate ${params.amount} fun, ${params.kind === 'draw' ? 'visually drawable' : 'easy to give subtle clues about'} party words/phrases in ${langLabel} about "${normalizedTopic}". Format: {"words":["..."]}`;

  try {
    const endpoint = getSafeLlmUrl();
    const model = process.env.LLM_MODEL || 'gpt-4o-mini';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);

    const res = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.8,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    clearTimeout(timeout);

    if (!res.ok) {
      throw new Error(`LLM HTTP ${res.status}`);
    }

    const payload = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) throw new Error('Empty LLM content');

    const json = JSON.parse(content);

    if (params.kind === 'trivia') {
      const validated = LlmTriviaSchema.safeParse(json);
      if (!validated.success) throw new Error('Invalid LLM trivia schema');
      const questions: TriviaQuestion[] = validated.data.questions.map((q, idx) => ({
        id: `llm-${Date.now()}-${idx}`,
        category: sanitizeText(q.category, 40) || 'general',
        difficulty: q.difficulty,
        question: sanitizeText(q.question, 240),
        options: q.options.map((o) => sanitizeText(o, 100)),
        correctIndex: q.correctIndex,
        source: 'api',
      }));
      const result: GeneratedPackResult = {
        ok: true,
        cached: false,
        topic: normalizedTopic,
        kind: params.kind,
        questions,
      };
      await redisStore.set(cacheKey, JSON.stringify(result), CACHE_TTL_SECONDS);
      if (params.roomCode) await saveRoomCustomTrivia(params.roomCode, questions);
      return result;
    }

    const validated = LlmWordsSchema.safeParse(json);
    if (!validated.success) throw new Error('Invalid LLM words schema');
    const words = validated.data.words.map((w) => sanitizeText(w, 32)).filter((w) => w.length >= 2);
    const result: GeneratedPackResult = {
      ok: true,
      cached: false,
      topic: normalizedTopic,
      kind: params.kind,
      words,
    };
    await redisStore.set(cacheKey, JSON.stringify(result), CACHE_TTL_SECONDS);
    if (params.roomCode) await saveRoomCustomWords(params.roomCode, params.kind, words);
    return result;
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : 'llm_error' }, 'Custom pack generation failed');
    return { ok: false, error: 'LLM_GENERATION_FAILED' };
  }
}
