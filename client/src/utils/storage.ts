import { getTodayKey } from './dailySeed';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const PROFILE_KEY = 'partyarcade:profile';
const BACKUP_PREFIX = 'partyarcade:';
const ALLOWED_BACKUP_KEY_RE =
  /^partyarcade:(?:lang|profile|achievements|muted|tts|voice|best2048|ghost:[a-z0-9:_-]{1,64}|(?:2048|reflex|wordle|memory|c4|othello|snake|mines|breaker):[a-z0-9:_-]{1,64})$/i;
const MAX_STRIP_DEPTH = 8;

function stripUnsafeKeys(value: unknown, depth = 0): unknown {
  if (depth > MAX_STRIP_DEPTH) return null;
  if (Array.isArray(value)) return value.map((item) => stripUnsafeKeys(item, depth + 1));
  if (value && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (!FORBIDDEN_KEYS.has(k)) {
        clean[k] = stripUnsafeKeys(v, depth + 1);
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
    const parsed = stripUnsafeKeys(JSON.parse(raw));
    if (parsed === null || parsed === undefined) return fallback;
    return parsed as T;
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
  const raw = readJson<unknown>(PROFILE_KEY, null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { name: '', avatar: '🎮' };
  }
  const obj = raw as Record<string, unknown>;
  return {
    name: typeof obj.name === 'string' ? obj.name.slice(0, 18) : '',
    avatar: typeof obj.avatar === 'string' && obj.avatar.length > 0 ? obj.avatar.slice(0, 8) : '🎮',
  };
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

function isValidBackupEntry(key: string, rawValue: string): boolean {
  if (!ALLOWED_BACKUP_KEY_RE.test(key) || rawValue.length > 64_000) return false;
  if (key === 'partyarcade:lang') return rawValue === 'en' || rawValue === 'sv';
  if (key === 'partyarcade:muted' || key === 'partyarcade:tts' || key === 'partyarcade:voice') {
    return rawValue === '1' || rawValue === '0' || rawValue === 'true' || rawValue === 'false';
  }
  let parsed: unknown;
  try {
    parsed = stripUnsafeKeys(JSON.parse(rawValue));
  } catch {
    return false;
  }
  if (parsed === null || parsed === undefined) return false;
  if (key === 'partyarcade:profile') {
    return typeof parsed === 'object' && !Array.isArray(parsed);
  }
  if (key === 'partyarcade:achievements') {
    return Array.isArray(parsed) && parsed.every((id) => typeof id === 'string' && id.length <= 40);
  }
  return true;
}

export function importProgressBackup(rawJson: string): boolean {
  try {
    if (!rawJson || rawJson.length > 200_000) return false;
    const parsed = stripUnsafeKeys(JSON.parse(rawJson)) as Partial<ProgressBackup>;
    if (!parsed || parsed.version !== 1 || !parsed.entries || typeof parsed.entries !== 'object' || Array.isArray(parsed.entries)) {
      return false;
    }
    let count = 0;
    for (const [k, v] of Object.entries(parsed.entries)) {
      if (typeof v !== 'string' || !isValidBackupEntry(k, v)) continue;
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

export function getStreak(key: string, date: Date = new Date()): StreakData {
  const raw = readJson<unknown>(key, null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { current: 0, best: 0, lastDate: null };
  }
  const obj = raw as Record<string, unknown>;
  const rawCurrent =
    typeof obj.current === 'number' && Number.isFinite(obj.current) && obj.current >= 0 ? obj.current : 0;
  const best = typeof obj.best === 'number' && Number.isFinite(obj.best) && obj.best >= 0 ? obj.best : 0;
  const lastDate = typeof obj.lastDate === 'string' ? obj.lastDate : null;

  const today = getTodayKey(date);
  const yesterdayDate = new Date(date);
  yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1);
  const yesterday = getTodayKey(yesterdayDate);
  const isActive = lastDate === today || lastDate === yesterday;

  return {
    current: isActive ? rawCurrent : 0,
    best,
    lastDate,
  };
}

export function recordDailyCompletion(key: string, date: Date = new Date()): StreakData {
  const today = getTodayKey(date);
  const current = getStreak(key, date);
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
