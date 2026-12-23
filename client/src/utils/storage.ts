import { getTodayKey } from './dailySeed';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function stripUnsafeKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripUnsafeKeys);
  if (value && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (!FORBIDDEN_KEYS.has(k)) {
        clean[k] = stripUnsafeKeys(v);
      }
    }
    return clean;
  }
  return value;
}

export function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw || raw.length > 64_000) return fallback;
    return stripUnsafeKeys(JSON.parse(raw)) as T;
  } catch {
    return fallback;
  }
}

export function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export interface StreakData {
  current: number;
  best: number;
  lastDate: string | null;
}

export function getStreak(key: string): StreakData {
  return readJson<StreakData>(key, { current: 0, best: 0, lastDate: null });
}

export function recordDailyCompletion(key: string, date: Date = new Date()): StreakData {
  const today = getTodayKey(date);
  const current = getStreak(key);
  if (current.lastDate === today) return current;

  const yesterdayDate = new Date(date);
  yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1);
  const yesterday = getTodayKey(yesterdayDate);

  const nextStreak = current.lastDate === yesterday ? current.current + 1 : 1;
  const updated: StreakData = {
    current: nextStreak,
    best: Math.max(current.best, nextStreak),
    lastDate: today,
  };
  writeJson(key, updated);
  return updated;
}

export function isDailyCompletedToday(key: string, date: Date = new Date()): boolean {
  return getStreak(key).lastDate === getTodayKey(date);
}
