import { getTodayKey } from './dailySeed';
import { readJson, writeJson } from './storage';

export type ChallengeGame = 'breaker' | '2048';

export interface GhostRun {
  game: ChallengeGame;
  seed: string;
  score: number;
  dateKey: string;
  meta: {
    maxTile?: number;
    moves?: number;
    level?: number;
    maxCombo?: number;
  };
  savedAt: number;
}

const GHOST_STORAGE_PREFIX = 'partyarcade:ghost:';
const SAFE_SEED_RE = /^[a-zA-Z0-9_-]{1,32}$/;
const CHALLENGE_PARAM_RE = /^(breaker|2048):([a-zA-Z0-9_-]{1,32}):(\d{1,8}):(\d{1,6})$/;

function storageKey(game: ChallengeGame, dateKey: string): string {
  return `${GHOST_STORAGE_PREFIX}${game}:${dateKey}`;
}

/** Reads the player's best Daily Challenge ghost run (prototype-pollution guarded via readJson). */
export function getDailyGhost(game: ChallengeGame, dateKey: string = getTodayKey()): GhostRun | null {
  const data = readJson<GhostRun | null>(storageKey(game, dateKey), null);
  if (!data || typeof data !== 'object') return null;
  if (data.game !== game || typeof data.score !== 'number' || !Number.isFinite(data.score)) return null;
  if (typeof data.seed !== 'string' || !SAFE_SEED_RE.test(data.seed)) return null;
  return data;
}

/** Saves the run if it beats the existing Daily Challenge best for that seed/date. */
export function saveDailyGhostIfBest(run: GhostRun): { saved: boolean; best: GhostRun } {
  const existing = getDailyGhost(run.game, run.dateKey);
  if (existing && existing.score >= run.score) {
    return { saved: false, best: existing };
  }
  const safeRun: GhostRun = {
    game: run.game,
    seed: SAFE_SEED_RE.test(run.seed) ? run.seed : run.dateKey,
    score: Math.max(0, Math.min(99_999_999, Math.floor(run.score))),
    dateKey: run.dateKey,
    meta: {
      ...(typeof run.meta.maxTile === 'number' ? { maxTile: Math.floor(run.meta.maxTile) } : {}),
      ...(typeof run.meta.moves === 'number' ? { moves: Math.floor(run.meta.moves) } : {}),
      ...(typeof run.meta.level === 'number' ? { level: Math.floor(run.meta.level) } : {}),
      ...(typeof run.meta.maxCombo === 'number' ? { maxCombo: Math.floor(run.meta.maxCombo) } : {}),
    },
    savedAt: Date.now(),
  };
  writeJson(storageKey(run.game, run.dateKey), safeRun);
  return { saved: true, best: safeRun };
}

export function encodeChallengeParam(run: GhostRun): string {
  const extra = run.game === '2048' ? (run.meta.maxTile ?? 0) : (run.meta.level ?? 1);
  const clampedScore = Math.max(0, Math.min(99_999_999, Math.floor(run.score)));
  const clampedExtra = Math.max(0, Math.min(999_999, Math.floor(extra)));
  return `${run.game}:${run.seed}:${clampedScore}:${clampedExtra}`;
}

export interface ParsedChallenge {
  game: ChallengeGame;
  seed: string;
  targetScore: number;
  extra: number; // maxTile for 2048, level for breaker
}

export function parseChallengeParam(raw: string | null | undefined): ParsedChallenge | null {
  if (!raw || typeof raw !== 'string' || raw.length > 80) return null;
  const match = raw.trim().match(CHALLENGE_PARAM_RE);
  if (!match) return null;
  const [, game, seed, scoreStr, extraStr] = match;
  const targetScore = Number.parseInt(scoreStr, 10);
  const extra = Number.parseInt(extraStr, 10);
  if (!Number.isFinite(targetScore) || !Number.isFinite(extra)) return null;
  return {
    game: game as ChallengeGame,
    seed,
    targetScore,
    extra,
  };
}

export function buildChallengeUrl(run: GhostRun, origin?: string): string {
  const base = origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  const param = encodeURIComponent(encodeChallengeParam(run));
  return `${base}/?game=${run.game}&challenge=${param}`;
}

export function readChallengeFromLocation(expectedGame: ChallengeGame): ParsedChallenge | null {
  if (typeof window === 'undefined') return null;
  const param = new URLSearchParams(window.location.search).get('challenge');
  const parsed = parseChallengeParam(param);
  if (!parsed || parsed.game !== expectedGame) return null;
  return parsed;
}
