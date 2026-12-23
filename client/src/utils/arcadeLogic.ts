import { createSeededRng } from './dailySeed';

export type Grid = number[][];
export type Direction = 'left' | 'right' | 'up' | 'down';

export function createEmptyGrid(): Grid {
  return Array.from({ length: 4 }, () => [0, 0, 0, 0]);
}

export function cloneGrid(grid: Grid): Grid {
  return grid.map((row) => [...row]);
}

export function getEmptyCells(grid: Grid): Array<[number, number]> {
  const empty: Array<[number, number]> = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      if (grid[r][c] === 0) empty.push([r, c]);
    }
  }
  return empty;
}

export function addRandomTile(grid: Grid, rng: () => number = Math.random): Grid {
  const next = cloneGrid(grid);
  const empty = getEmptyCells(next);
  if (empty.length === 0) return next;
  const [r, c] = empty[Math.floor(rng() * empty.length)];
  next[r][c] = rng() < 0.9 ? 2 : 4;
  return next;
}

export function init2048Board(seed?: number): Grid {
  const rng = seed !== undefined ? createSeededRng(seed) : Math.random;
  let grid = createEmptyGrid();
  grid = addRandomTile(grid, rng);
  grid = addRandomTile(grid, rng);
  return grid;
}

/** Slides and merges a single row to the left. */
export function slideRowLeft(row: number[]): { row: number[]; gained: number; merged: boolean } {
  const nonZero = row.filter((v) => v !== 0);
  const result: number[] = [];
  let gained = 0;
  let merged = false;

  for (let i = 0; i < nonZero.length; i++) {
    if (i + 1 < nonZero.length && nonZero[i] === nonZero[i + 1]) {
      const value = nonZero[i] * 2;
      result.push(value);
      gained += value;
      merged = true;
      i++; // skip paired tile
    } else {
      result.push(nonZero[i]);
    }
  }

  while (result.length < 4) result.push(0);
  return { row: result, gained, merged };
}

function rotateGridClockwise(grid: Grid): Grid {
  const next = createEmptyGrid();
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      next[c][3 - r] = grid[r][c];
    }
  }
  return next;
}

export function move2048(
  grid: Grid,
  direction: Direction
): { grid: Grid; gained: number; moved: boolean; merged: boolean } {
  // Normalize every direction to "left" using clockwise rotations
  const rotations =
    direction === 'left' ? 0 : direction === 'down' ? 1 : direction === 'right' ? 2 : 3;

  let working = cloneGrid(grid);
  for (let i = 0; i < rotations; i++) {
    working = rotateGridClockwise(working);
  }

  let totalGained = 0;
  let anyMerged = false;
  let moved = false;

  const shifted = working.map((row) => {
    const res = slideRowLeft(row);
    totalGained += res.gained;
    if (res.merged) anyMerged = true;
    if (res.row.some((v, idx) => v !== row[idx])) moved = true;
    return res.row;
  });

  let restored = shifted;
  const backRotations = (4 - rotations) % 4;
  for (let i = 0; i < backRotations; i++) {
    restored = rotateGridClockwise(restored);
  }

  return { grid: restored, gained: totalGained, moved, merged: anyMerged };
}

export function getMaxTile(grid: Grid): number {
  let max = 0;
  for (const row of grid) {
    for (const val of row) {
      if (val > max) max = val;
    }
  }
  return max;
}

export function canMove2048(grid: Grid): boolean {
  if (getEmptyCells(grid).length > 0) return true;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const val = grid[r][c];
      if (c + 1 < 4 && grid[r][c + 1] === val) return true;
      if (r + 1 < 4 && grid[r + 1][c] === val) return true;
    }
  }
  return false;
}

// ============================================================================
// WORD PUZZLE (Wordle) MATCHING LOGIC
// ============================================================================
export type LetterStatus = 'correct' | 'present' | 'absent';

/**
 * Evaluates a 5-letter guess against the target word using standard two-pass
 * Wordle rules so duplicate letters are scored accurately.
 */
export function evaluateWordGuess(guess: string, target: string): LetterStatus[] {
  const g = guess.toUpperCase();
  const t = target.toUpperCase();
  const len = t.length;
  const result: LetterStatus[] = Array(len).fill('absent');
  const remaining: Record<string, number> = {};

  // Pass 1: exact matches
  for (let i = 0; i < len; i++) {
    if (g[i] === t[i]) {
      result[i] = 'correct';
    } else {
      remaining[t[i]] = (remaining[t[i]] ?? 0) + 1;
    }
  }

  // Pass 2: misplaced letters
  for (let i = 0; i < len; i++) {
    if (result[i] === 'correct') continue;
    const ch = g[i];
    if (remaining[ch] && remaining[ch] > 0) {
      result[i] = 'present';
      remaining[ch] -= 1;
    }
  }

  return result;
}

export function mergeKeyboardStatuses(
  current: Record<string, LetterStatus>,
  guess: string,
  statuses: LetterStatus[]
): Record<string, LetterStatus> {
  const rank: Record<LetterStatus, number> = { absent: 1, present: 2, correct: 3 };
  const next = { ...current };
  for (let i = 0; i < guess.length; i++) {
    const ch = guess[i].toUpperCase();
    const st = statuses[i];
    if (!next[ch] || rank[st] > rank[next[ch]]) {
      next[ch] = st;
    }
  }
  return next;
}

// ============================================================================
// REFLEX SCORING LOGIC
// ============================================================================
export function calculateReflexHitScore(combo: number): number {
  const multiplier = Math.min(1 + Math.floor(combo / 3) * 0.5, 4);
  return Math.round(50 * multiplier);
}

export function getReflexSpawnInterval(elapsedSeconds: number): number {
  // Starts at 1150ms, ramps smoothly down to 480ms near the end of 30s
  const progress = Math.min(1, Math.max(0, elapsedSeconds / 30));
  return Math.round(1150 - progress * 670);
}

// ============================================================================
// MEMORY MATCH BOARD GENERATOR
// ============================================================================
export const MEMORY_SYMBOLS = ['🚀', '🎮', '⚡', '🔥', '🎧', '🌟', '👾', '🏆'];

export interface MemoryCard {
  id: number;
  symbol: string;
}

export function createMemoryDeck(seed?: number): MemoryCard[] {
  const rng = seed !== undefined ? createSeededRng(seed) : Math.random;
  const deck = [...MEMORY_SYMBOLS, ...MEMORY_SYMBOLS];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck.map((symbol, id) => ({ id, symbol }));
}
