import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizeRemotePack } from './services/contentPackService.js';
import { selectFreshFromPool } from './services/contentRotation.js';
import { fetchTriviaQuestions, mergeQuestionPools } from './services/triviaService.js';
import type { TriviaQuestion } from './types.js';

describe('Content rotation & anti-repetition', () => {
  it('never repeats items until the pool is exhausted, then cycles cleanly', () => {
    const pool = ['a', 'b', 'c', 'd'];
    let seen: string[] = [];

    for (let i = 0; i < 4; i++) {
      const res = selectFreshFromPool(pool, seen, (x) => x, 1);
      expect(res.cycled).toBe(false);
      expect(seen).not.toContain(res.items[0]);
      seen = res.nextSeenIds;
    }

    expect(new Set(seen).size).toBe(4);

    // 5th pick starts a fresh rotation cycle
    const nextCycle = selectFreshFromPool(pool, seen, (x) => x, 1);
    expect(nextCycle.cycled).toBe(true);
    expect(nextCycle.items.length).toBe(1);
  });

  it('deduplicates and caps rolling trivia question pools', () => {
    const makeQ = (id: string, text: string): TriviaQuestion => ({
      id,
      category: 'general',
      difficulty: 'easy',
      question: text,
      options: ['A', 'B', 'C', 'D'],
      correctIndex: 0,
      source: 'api',
    });

    const existing = [makeQ('1', 'What is 2+2?'), makeQ('2', 'Capital of Sweden?')];
    const incoming = [makeQ('3', 'What is 2+2?'), makeQ('4', 'Largest ocean?')];

    const merged = mergeQuestionPools(existing, incoming, 10);
    expect(merged.length).toBe(3);
    expect(merged.map((q) => q.question)).toContain('Largest ocean?');

    const capped = mergeQuestionPools(existing, incoming, 2);
    expect(capped.length).toBe(2);
  });

  it('validates and sanitizes remote content packs', () => {
    const valid = normalizeRemotePack({
      version: '2026-12',
      trivia: [
        {
          id: 'r1',
          language: 'sv',
          category: 'kultur',
          difficulty: 'easy',
          question: '  Vad heter Sveriges   huvudstad?\u0000 ',
          options: ['Stockholm', 'Oslo', 'Köpenhamn', 'Helsingfors'],
          correctIndex: 0,
        },
      ],
      imposterWords: [{ language: 'sv', category: 'Vinter', word: 'Pulka' }],
      drawWords: [{ language: 'en', category: 'Space', word: 'Comet' }],
    });

    expect(valid).not.toBeNull();
    expect(valid?.trivia.sv[0].question).toBe('Vad heter Sveriges huvudstad?');
    expect(valid?.imposterWords.sv[0].word).toBe('Pulka');
    expect(valid?.drawWords.en[0].word).toBe('Comet');

    // Rejects malformed pack
    const invalid = normalizeRemotePack({ version: 'bad', trivia: [{ question: 'missing fields' }] });
    expect(invalid).toBeNull();
  });

  it('avoids repeating Swedish trivia questions across consecutive rounds in the same room', async () => {
    const roomCode = 'TEST';
    const round1 = await fetchTriviaQuestions('sv', 6, 'any', 'any', roomCode);
    const round2 = await fetchTriviaQuestions('sv', 6, 'any', 'any', roomCode);

    const set1 = new Set(round1.questions.map((q) => q.question));
    const overlap = round2.questions.filter((q) => set1.has(q.question));
    expect(overlap.length).toBe(0);
  });

  it('validates the shipped docs/content-feed.json schema', () => {
    const feedPath = path.resolve(process.cwd(), 'docs/content-feed.json');
    const raw = JSON.parse(fs.readFileSync(feedPath, 'utf8'));
    const normalized = normalizeRemotePack(raw);
    expect(normalized).not.toBeNull();
    expect(normalized!.trivia.sv.length).toBeGreaterThanOrEqual(3);
    expect(normalized!.trivia.en.length).toBeGreaterThanOrEqual(3);
  });
});
