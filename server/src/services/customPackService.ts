import crypto from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.js';
import {
  buildLocalPresetPack,
  listThemePackPresets,
  type ThemePackPresetMeta,
} from '../data/themePacks.js';
import { logger } from '../logger.js';
import { redisStore } from '../redisClient.js';
import { sanitizeText, SharePackSchema } from '../schemas.js';
import type { Language, TriviaQuestion } from '../types.js';

const CACHE_TTL_SECONDS = 24 * 60 * 60;
const SHARED_PACK_TTL_SECONDS = 7 * 24 * 60 * 60;
const SHARED_PACK_PREFIX = 'sharedPack:';
const SHARE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CUSTOM_TRIVIA_PREFIX = 'room:customTrivia:';
const CUSTOM_WORDS_PREFIX = 'room:customWords:';

export const DEFAULT_GEMINI_API_URL =
  'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
export const DEFAULT_OPENAI_API_URL = 'https://api.openai.com/v1/chat/completions';
export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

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
  source?: 'llm' | 'local';
  topic?: string;
  kind?: 'trivia' | 'imposter' | 'draw';
  words?: string[];
  questions?: TriviaQuestion[];
  availablePresets?: ThemePackPresetMeta[];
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

export async function clearRoomCustomPacks(roomCode: string): Promise<void> {
  const upper = roomCode.toUpperCase();
  await Promise.all([
    redisStore.del(`${CUSTOM_TRIVIA_PREFIX}${upper}`),
    redisStore.del(`${CUSTOM_WORDS_PREFIX}imposter:${upper}`),
    redisStore.del(`${CUSTOM_WORDS_PREFIX}draw:${upper}`),
  ]);
}

/**
 * Resolves the LLM OpenAI-compatible endpoint & model.
 * Defaults to Google Gemini's free-tier OpenAI-compatible endpoint unless
 * `LLM_API_URL` is explicitly configured or an OpenAI-style `sk-` key is detected.
 */
export function resolveLlmTarget(
  apiKey: string,
  configuredUrl: string | undefined = process.env.LLM_API_URL,
  configuredModel: string | undefined = process.env.LLM_MODEL
): { endpoint: string; model: string } {
  const looksLikeOpenAi = apiKey.startsWith('sk-') && !configuredUrl;
  const rawUrl = configuredUrl?.trim() || (looksLikeOpenAi ? DEFAULT_OPENAI_API_URL : DEFAULT_GEMINI_API_URL);
  const parsed = new URL(rawUrl);
  const allowLocalHttp =
    !config.isProd &&
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  if (parsed.protocol !== 'https:' && !allowLocalHttp) {
    throw new Error('LLM_API_URL must use HTTPS');
  }
  const model =
    configuredModel?.trim() ||
    (parsed.hostname.includes('openai.com') ? DEFAULT_OPENAI_MODEL : DEFAULT_GEMINI_MODEL);
  return { endpoint: parsed.toString(), model };
}

/** Strips optional ```json ... ``` markdown fences some models emit around JSON. */
export function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

/** Loads a zero-cost local example theme pack into the room (works without any API key). */
export async function loadPresetPack(params: {
  presetId: string;
  language: Language;
  kind: 'trivia' | 'imposter' | 'draw';
  amount: number;
  roomCode?: string;
}): Promise<GeneratedPackResult> {
  const built = buildLocalPresetPack(params);
  if (!built) {
    return {
      ok: false,
      error: 'PRESET_NOT_FOUND',
      availablePresets: listThemePackPresets(params.language),
    };
  }

  if (params.roomCode && built.questions) {
    await saveRoomCustomTrivia(params.roomCode, built.questions);
  }
  if (params.roomCode && built.words && params.kind !== 'trivia') {
    await saveRoomCustomWords(params.roomCode, params.kind, built.words);
  }

  return {
    ok: true,
    cached: true,
    source: 'local',
    topic: built.topic,
    kind: params.kind,
    questions: built.questions,
    words: built.words,
  };
}

/**
 * Generates optional themed Swedish/English Trivia or Word packs using the
 * server-only LLM_API_KEY (defaults to Google Gemini's free OpenAI-compatible
 * endpoint; override via LLM_API_URL / LLM_MODEL for any compatible provider).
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
    return {
      ok: false,
      error: 'LLM_NOT_CONFIGURED',
      availablePresets: listThemePackPresets(params.language),
    };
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
      return { ...parsed, cached: true, source: 'llm' };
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

  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const { endpoint, model } = resolveLlmTarget(apiKey);
    const controller = new AbortController();
    timeout = setTimeout(() => controller.abort(), 12_000);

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

    if (!res.ok) {
      throw new Error(`LLM HTTP ${res.status}`);
    }

    const payload = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) throw new Error('Empty LLM content');

    const json = JSON.parse(stripJsonCodeFences(content));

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
        source: 'llm',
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
      source: 'llm',
      topic: normalizedTopic,
      kind: params.kind,
      words,
    };
    await redisStore.set(cacheKey, JSON.stringify(result), CACHE_TTL_SECONDS);
    if (params.roomCode) await saveRoomCustomWords(params.roomCode, params.kind, words);
    return result;
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : 'llm_error' }, 'Custom pack generation failed');
    return {
      ok: false,
      error: 'LLM_GENERATION_FAILED',
      availablePresets: listThemePackPresets(params.language),
    };
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export interface StoredSharedPack {
  code: string;
  title?: string;
  language: Language;
  kind: 'trivia' | 'imposter' | 'draw';
  words?: string[];
  questions?: TriviaQuestion[];
  createdAt: number;
  expiresInSeconds: number;
}

function generateShareCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += SHARE_CODE_ALPHABET[crypto.randomInt(0, SHARE_CODE_ALPHABET.length)];
  }
  return code;
}

/** Saves a Zod-validated custom pack under a short CSPRNG share code in Redis with 7-day TTL. */
export async function createSharedPack(input: z.infer<typeof SharePackSchema>): Promise<StoredSharedPack> {
  let code = generateShareCode();
  for (let attempt = 0; attempt < 5; attempt++) {
    const exists = await redisStore.get(`${SHARED_PACK_PREFIX}${code}`);
    if (!exists) break;
    code = generateShareCode();
  }

  const questions: TriviaQuestion[] | undefined = input.questions?.map((q, idx) => ({
    id: `shared-${code}-${idx}`,
    category: q.category,
    difficulty: q.difficulty,
    question: q.question,
    options: q.options,
    correctIndex: q.correctIndex,
    source: 'local',
  }));

  const stored: StoredSharedPack = {
    code,
    ...(input.title ? { title: input.title } : {}),
    language: input.language,
    kind: input.kind,
    ...(input.words && input.words.length > 0 ? { words: input.words } : {}),
    ...(questions && questions.length > 0 ? { questions } : {}),
    createdAt: Date.now(),
    expiresInSeconds: SHARED_PACK_TTL_SECONDS,
  };

  await redisStore.set(`${SHARED_PACK_PREFIX}${code}`, JSON.stringify(stored), SHARED_PACK_TTL_SECONDS);
  return stored;
}

export async function getSharedPack(code: string): Promise<StoredSharedPack | null> {
  const normalized = code.trim().toUpperCase();
  const raw = await redisStore.get(`${SHARED_PACK_PREFIX}${normalized}`);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredSharedPack;
    const check = SharePackSchema.safeParse({
      title: parsed.title,
      language: parsed.language,
      kind: parsed.kind,
      words: parsed.words,
      questions: parsed.questions,
    });
    if (!check.success) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function applySharedPackToRoom(code: string, roomCode: string): Promise<StoredSharedPack | null> {
  const pack = await getSharedPack(code);
  if (!pack) return null;
  if (pack.questions && pack.questions.length > 0) {
    await saveRoomCustomTrivia(roomCode, pack.questions);
  }
  if (pack.words && pack.words.length > 0 && pack.kind !== 'trivia') {
    await saveRoomCustomWords(roomCode, pack.kind, pack.words);
  }
  return pack;
}
