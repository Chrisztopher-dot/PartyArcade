import { getTodayKey } from './dailySeed';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const PROFILE_KEY = 'partyarcade:profile';
const BACKUP_PREFIX = 'partyarcade:';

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

export interface PlayerProfile {
  name: string;
  avatar: string;
}

export function getSavedProfile(): PlayerProfile {
  return readJson<PlayerProfile>(PROFILE_KEY, { name: '', avatar: '🎮' });
}

export function saveProfile(profile: Partial<PlayerProfile>): void {
  const current = getSavedProfile();
  writeJson(PROFILE_KEY, {
    name: typeof profile.name === 'string' ? profile.name.slice(0, 18) : current.name,
    avatar: typeof profile.avatar === 'string' && profile.avatar.length > 0 ? profile.avatar.slice(0, 8) : current.avatar,
  });
}

export interface ProgressBackup {
  version: 1;
  exportedAt: string;
  entries: Record<string, string>;
}

export function exportProgressBackup(): string {
  const entries: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(BACKUP_PREFIX)) continue;
      const val = localStorage.getItem(k);
      if (val !== null && val.length <= 64_000) {
        entries[k] = val;
      }
    }
  } catch {
    // ignore
  }
  const backup: ProgressBackup = {
    version: 1,
    exportedAt: new Date().toISOString(),
    entries,
  };
  return JSON.stringify(backup, null, 2);
}

export function importProgressBackup(rawJson: string): boolean {
  try {
    if (!rawJson || rawJson.length > 200_000) return false;
    const parsed = stripUnsafeKeys(JSON.parse(rawJson)) as Partial<ProgressBackup>;
    if (!parsed || parsed.version !== 1 || !parsed.entries || typeof parsed.entries !== 'object') {
      return false;
    }
    let count = 0;
    for (const [k, v] of Object.entries(parsed.entries)) {
      if (!k.startsWith(BACKUP_PREFIX) || typeof v !== 'string' || v.length > 64_000) continue;
      localStorage.setItem(k, v);
      count += 1;
      if (count >= 100) break;
    }
    return count > 0;
  } catch {
    return false;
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
