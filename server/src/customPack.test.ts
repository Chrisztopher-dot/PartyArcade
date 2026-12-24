import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';
import { listThemePackPresets } from './data/themePacks.js';
import { PresetPackSchema } from './schemas.js';
import {
  DEFAULT_GEMINI_API_URL,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_OPENAI_API_URL,
  DEFAULT_OPENAI_MODEL,
  generateThemedPack,
  getRoomCustomTrivia,
  getRoomCustomWords,
  loadPresetPack,
  resolveLlmTarget,
  stripJsonCodeFences,
} from './services/customPackService.js';

describe('Custom pack LLM configuration & safety', () => {
  const originalKey = process.env.LLM_API_KEY;

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.LLM_API_KEY;
    } else {
      process.env.LLM_API_KEY = originalKey;
    }
  });

  it('defaults to Gemini free OpenAI-compatible endpoint and detects explicit overrides', () => {
    expect(resolveLlmTarget('demo-gemini-key', undefined, undefined)).toEqual({
      endpoint: DEFAULT_GEMINI_API_URL,
      model: DEFAULT_GEMINI_MODEL,
    });

    expect(resolveLlmTarget('sk-demo', undefined, undefined)).toEqual({
      endpoint: DEFAULT_OPENAI_API_URL,
      model: DEFAULT_OPENAI_MODEL,
    });

    expect(
      resolveLlmTarget('custom-key', 'https://api.openai.com/v1/chat/completions', 'gpt-4.1-mini')
    ).toEqual({
      endpoint: 'https://api.openai.com/v1/chat/completions',
      model: 'gpt-4.1-mini',
    });
  });

  it('strips optional markdown code fences around JSON output', () => {
    expect(stripJsonCodeFences('```json\n{"words":["Fika"]}\n```')).toBe('{"words":["Fika"]}');
    expect(stripJsonCodeFences('{"words":["Fika"]}')).toBe('{"words":["Fika"]}');
  });

  it('validates LLM_API_URL HTTPS rule and rate-limit env defaults in loadConfig', () => {
    const cfg = loadConfig({ NODE_ENV: 'development' });
    expect(cfg.llmRateLimitMax).toBe(5);
    expect(cfg.llmRateLimitWindowMs).toBe(15 * 60_000);

    const custom = loadConfig({
      NODE_ENV: 'development',
      LLM_RATE_LIMIT_MAX: '3',
      LLM_RATE_LIMIT_WINDOW_MINUTES: '30',
    });
    expect(custom.llmRateLimitMax).toBe(3);
    expect(custom.llmRateLimitWindowMs).toBe(30 * 60_000);

    expect(() =>
      loadConfig({ NODE_ENV: 'production', LLM_API_URL: 'http://example.com/chat' })
    ).toThrow(/HTTPS/);
  });

  it('returns LLM_NOT_CONFIGURED with local presets when LLM_API_KEY is missing', async () => {
    delete process.env.LLM_API_KEY;
    const res = await generateThemedPack({
      topic: '90s Movies',
      language: 'sv',
      kind: 'trivia',
      amount: 5,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('LLM_NOT_CONFIGURED');
    expect(res.availablePresets?.length).toBeGreaterThanOrEqual(4);
  });

  it('lists and loads local preset theme packs cleanly into rooms without any API key', async () => {
    const svPresets = listThemePackPresets('sv');
    const enPresets = listThemePackPresets('en');
    expect(svPresets.length).toBe(enPresets.length);
    expect(svPresets.length).toBeGreaterThanOrEqual(4);

    const triviaRes = await loadPresetPack({
      presetId: 'pop90s',
      language: 'sv',
      kind: 'trivia',
      amount: 4,
      roomCode: 'TST1',
    });
    expect(triviaRes.ok).toBe(true);
    expect(triviaRes.source).toBe('local');
    expect(triviaRes.questions?.length).toBe(4);
    for (const q of triviaRes.questions ?? []) {
      expect(q.options.length).toBe(4);
      expect(q.correctIndex).toBeGreaterThanOrEqual(0);
      expect(q.correctIndex).toBeLessThanOrEqual(3);
    }
    const savedTrivia = await getRoomCustomTrivia('TST1');
    expect(savedTrivia.length).toBe(4);

    const drawRes = await loadPresetPack({
      presetId: 'fika',
      language: 'en',
      kind: 'draw',
      amount: 8,
      roomCode: 'TST2',
    });
    expect(drawRes.ok).toBe(true);
    expect(drawRes.words?.length).toBe(8);
    expect((await getRoomCustomWords('TST2', 'draw')).length).toBe(8);

    const missing = await loadPresetPack({
      presetId: 'nonexistent',
      language: 'en',
      kind: 'trivia',
      amount: 5,
    });
    expect(missing.ok).toBe(false);
    expect(missing.error).toBe('PRESET_NOT_FOUND');
  });

  it('validates PresetPackSchema safely', () => {
    expect(
      PresetPackSchema.safeParse({
        presetId: 'pop90s',
        language: 'sv',
        kind: 'trivia',
        amount: 6,
        roomCode: 'AB12',
      }).success
    ).toBe(true);

    expect(
      PresetPackSchema.safeParse({
        presetId: '../etc/passwd',
        language: 'sv',
        kind: 'trivia',
      }).success
    ).toBe(false);
  });
});
