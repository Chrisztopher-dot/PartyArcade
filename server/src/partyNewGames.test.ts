import { describe, expect, it } from 'vitest';
import { normalizeBluffAnswer } from './data/bluffPrompts.js';
import { pickRandomCombo, validateBombWord } from './data/bombData.js';
import { BluffSubmitSchema, BluffVoteSchema, BombSubmitSchema, GameTypeSchema } from './schemas.js';

describe('Ordbomb validation & combos', () => {
  it('accepts dictionary words containing combo in SV and EN', () => {
    expect(validateBombWord('stjärna', 'ST', 'sv', [])).toEqual({
      ok: true,
      word: 'stjärna',
      source: 'dict',
    });
    expect(validateBombWord('star', 'ST', 'en', []).ok).toBe(true);
    expect(validateBombWord('lärare', 'ÄR', 'sv', [])).toEqual({
      ok: true,
      word: 'lärare',
      source: 'dict',
    });
  });

  it('supports fallback validation for legitimate inflections while rejecting gibberish', () => {
    const fallback = validateBombWord('cykelbana', 'AN', 'sv', []);
    expect(fallback).toEqual({ ok: true, word: 'cykelbana', source: 'fallback' });

    expect(validateBombWord('stst', 'ST', 'en', [])).toEqual({ ok: false, reason: 'NOT_A_WORD' });
    expect(validateBombWord('stzzz', 'ST', 'en', [])).toEqual({ ok: false, reason: 'NOT_A_WORD' });
    expect(validateBombWord('staaa', 'ST', 'en', [])).toEqual({ ok: false, reason: 'NOT_A_WORD' });
  });

  it('rejects missing combo, reused word, and invalid chars', () => {
    expect(validateBombWord('apple', 'ST', 'en', [])).toEqual({ ok: false, reason: 'MISSING_COMBO' });
    expect(validateBombWord('stone', 'ST', 'en', ['stone'])).toEqual({ ok: false, reason: 'ALREADY_USED' });
    expect(validateBombWord('st0ne', 'ST', 'en', [])).toEqual({ ok: false, reason: 'INVALID_CHARS' });
    expect(validateBombWord('st', 'ST', 'en', [])).toEqual({ ok: false, reason: 'TOO_SHORT' });
  });

  it('picks non-repeating random combos', () => {
    for (let i = 0; i < 20; i++) {
      expect(pickRandomCombo('sv', 'ST')).not.toBe('ST');
      expect(pickRandomCombo('en', 'TH')).not.toBe('TH');
    }
  });
});

describe('Bluffa Rätt normalization & schemas', () => {
  it('normalizes punctuation and case when checking truth matches', () => {
    expect(normalizeBluffAnswer('  A guinea pig! ')).toBe('a guinea pig');
    expect(normalizeBluffAnswer('Ett paket tuggummi.')).toBe('ett paket tuggummi');
  });

  it('validates new game types and payloads with Zod', () => {
    expect(GameTypeSchema.parse('bomb')).toBe('bomb');
    expect(GameTypeSchema.parse('bluff')).toBe('bluff');
    expect(BombSubmitSchema.safeParse({ roomCode: 'ABCD', word: 'stjärna' }).success).toBe(true);
    expect(BluffSubmitSchema.safeParse({ roomCode: 'ABCD', text: 'Falskt svar!' }).success).toBe(true);
    expect(BluffVoteSchema.safeParse({ roomCode: 'ABCD', optionId: 'truth' }).success).toBe(true);
    expect(BluffSubmitSchema.safeParse({ roomCode: 'ABCD', text: '' }).success).toBe(false);
  });
});
