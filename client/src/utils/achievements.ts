import type { AchievementId } from '../types';
import { readJson, writeJson } from './storage';

const STORAGE_KEY = 'partyarcade:achievements';

export const ALL_ACHIEVEMENTS: Array<{ id: AchievementId; icon: string }> = [
  { id: 'quick_thinker', icon: '⚡' },
  { id: 'master_detective', icon: '🕵️' },
  { id: 'polyglot', icon: '🌍' },
  { id: 'artist', icon: '🎨' },
  { id: 'tile_master', icon: '🧩' },
  { id: 'reflex_pro', icon: '🔥' },
  { id: 'word_wizard', icon: '📝' },
  { id: 'daily_streaker', icon: '📅' },
];

type UnlockListener = (id: AchievementId) => void;
const listeners = new Set<UnlockListener>();

export function getUnlockedAchievements(): AchievementId[] {
  return readJson<AchievementId[]>(STORAGE_KEY, []);
}

export function unlockAchievement(id: AchievementId): boolean {
  if (typeof window === 'undefined') return false;
  const current = getUnlockedAchievements();
  if (current.includes(id)) return false;
  writeJson(STORAGE_KEY, [...current, id]);
  listeners.forEach((fn) => fn(id));
  return true;
}

export function subscribeAchievements(listener: UnlockListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
