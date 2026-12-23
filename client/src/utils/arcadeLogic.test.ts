import { describe, expect, it } from 'vitest';
import {
  calculateReflexHitScore,
  canMove2048,
  evaluateWordGuess,
  getReflexSpawnInterval,
  init2048Board,
  move2048,
  slideRowLeft,
} from './arcadeLogic';
import { createSeededRng, getTodayKey, hashSeed, pickDailyIndex } from './dailySeed';

describe('2048 logic', () => {
  it('slides and merges pairs accurately without double-merging', () => {
    expect(slideRowLeft([2, 2, 0, 0])).toEqual({ row: [4, 0, 0, 0], gained: 4, merged: true });
    expect(slideRowLeft([2, 2, 2, 2])).toEqual({ row: [4, 4, 0, 0], gained: 8, merged: true });
    expect(slideRowLeft([4, 2, 2, 0])).toEqual({ row: [4, 4, 0, 0], gained: 4, merged: true });
    expect(slideRowLeft([2, 4, 8, 16])).toEqual({ row: [2, 4, 8, 16], gained: 0, merged: false });
  });

  it('moves grid up, down, left, and right correctly', () => {
    const start = [
      [2, 0, 0, 2],
      [2, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 2],
    ];

    const left = move2048(start, 'left');
    expect(left.moved).toBe(true);
    expect(left.grid[0]).toEqual([4, 0, 0, 0]);

    const right = move2048(start, 'right');
    expect(right.grid[0]).toEqual([0, 0, 0, 4]);

    const up = move2048(start, 'up');
    expect(up.grid[0][0]).toBe(4);
    expect(up.grid[0][3]).toBe(4);

    const down = move2048(start, 'down');
    expect(down.grid[3][0]).toBe(4);
    expect(down.grid[3][3]).toBe(4);
  });

  it('detects when no more moves are available', () => {
    const locked = [
      [2, 4, 2, 4],
      [4, 2, 4, 2],
      [2, 4, 2, 4],
      [4, 2, 4, 2],
    ];
    expect(canMove2048(locked)).toBe(false);

    const mergeable = [
      [2, 4, 2, 4],
      [4, 2, 4, 2],
      [2, 4, 2, 4],
      [4, 2, 4, 4],
    ];
    expect(canMove2048(mergeable)).toBe(true);
  });

  it('creates identical 2048 starting boards for the same seed', () => {
    const seed = hashSeed('2048:2026-05-01');
    expect(init2048Board(seed)).toEqual(init2048Board(seed));
  });
});

describe('Word Puzzle matching logic', () => {
  it('matches exact, present, and absent letters', () => {
    expect(evaluateWordGuess('CRANE', 'CRANE')).toEqual([
      'correct',
      'correct',
      'correct',
      'correct',
      'correct',
    ]);
    expect(evaluateWordGuess('REACT', 'CRANE')).toEqual([
      'present',
      'present',
      'correct',
      'present',
      'absent',
    ]);
  });

  it('handles duplicate letters properly (two-pass Wordle rules)', () => {
    // Target has one E at index 4; guess has E at index 1 and 2 -> only one present
    expect(evaluateWordGuess('SPEED', 'CRANE')).toEqual([
      'absent',
      'absent',
      'present',
      'absent',
      'absent',
    ]);
    // Target APPLE has two Ps (1,2). Guess PUPPY has Ps at 0,2,3 -> idx 2 correct, idx 0 present, idx 3 absent
    expect(evaluateWordGuess('PUPPY', 'APPLE')).toEqual([
      'present',
      'absent',
      'correct',
      'absent',
      'absent',
    ]);
  });

  it('supports Swedish characters Å, Ä, Ö', () => {
    expect(evaluateWordGuess('ÄPPLE', 'ÄPPLE')).toEqual([
      'correct',
      'correct',
      'correct',
      'correct',
      'correct',
    ]);
    expect(evaluateWordGuess('SKÅNE', 'FÅGEL')).toEqual([
      'absent',
      'absent',
      'present',
      'absent',
      'present',
    ]);
  });
});

describe('Daily seed generator', () => {
  it('returns stable keys and deterministic sequences per date', () => {
    const date = new Date('2026-05-12T10:00:00Z');
    expect(getTodayKey(date)).toBe('2026-05-12');

    const a = createSeededRng(hashSeed('test:2026-05-12'));
    const b = createSeededRng(hashSeed('test:2026-05-12'));
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);

    const idx1 = pickDailyIndex(100, 'wordle:sv', date);
    const idx2 = pickDailyIndex(100, 'wordle:sv', date);
    expect(idx1).toBe(idx2);
    expect(idx1).toBeGreaterThanOrEqual(0);
    expect(idx1).toBeLessThan(100);
  });
});

describe('Reflex scoring & pacing', () => {
  it('scales score with combo and caps multiplier at 4x', () => {
    expect(calculateReflexHitScore(0)).toBe(50);
    expect(calculateReflexHitScore(3)).toBe(75);
    expect(calculateReflexHitScore(6)).toBe(100);
    expect(calculateReflexHitScore(100)).toBe(200);
  });

  it('accelerates spawn interval over 30 seconds', () => {
    expect(getReflexSpawnInterval(0)).toBeGreaterThan(getReflexSpawnInterval(15));
    expect(getReflexSpawnInterval(15)).toBeGreaterThan(getReflexSpawnInterval(30));
  });
});
