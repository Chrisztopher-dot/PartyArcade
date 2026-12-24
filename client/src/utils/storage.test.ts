import { beforeEach, describe, expect, it } from 'vitest';
import {
  exportProgressBackup,
  getSavedProfile,
  importProgressBackup,
  saveProfile,
} from './storage';

const mockStorage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    get length() {
      return mockStorage.size;
    },
    key: (i: number) => Array.from(mockStorage.keys())[i] ?? null,
    getItem: (k: string) => mockStorage.get(k) ?? null,
    setItem: (k: string, v: string) => mockStorage.set(k, v),
    removeItem: (k: string) => mockStorage.delete(k),
    clear: () => mockStorage.clear(),
  },
  configurable: true,
});

describe('Player profile & progress backup', () => {
  beforeEach(() => {
    mockStorage.clear();
  });

  it('saves and reads player profile safely', () => {
    saveProfile({ name: 'Chris', avatar: '🚀' });
    expect(getSavedProfile()).toEqual({ name: 'Chris', avatar: '🚀' });
  });

  it('exports and imports only partyarcade:* keys and rejects malformed backups', () => {
    mockStorage.set('partyarcade:best2048', '2048');
    mockStorage.set('unrelated:key', 'should-not-export');

    const exported = exportProgressBackup();
    expect(exported).toContain('partyarcade:best2048');
    expect(exported).not.toContain('unrelated:key');

    mockStorage.clear();
    expect(importProgressBackup('{not-json')).toBe(false);
    expect(importProgressBackup(JSON.stringify({ version: 2, entries: {} }))).toBe(false);
    expect(importProgressBackup(exported)).toBe(true);
    expect(mockStorage.get('partyarcade:best2048')).toBe('2048');
  });
});
