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

  it('rejects malformed profile/achievements backup entries and survives corrupted storage safely', () => {
    const poisoned = JSON.stringify({
      version: 1,
      entries: {
        'partyarcade:profile': 'null',
        'partyarcade:achievements': '{"bad":true}',
        'partyarcade:sessionToken': '"should-be-blocked"',
      },
    });
    expect(importProgressBackup(poisoned)).toBe(false);
    expect(mockStorage.has('partyarcade:sessionToken')).toBe(false);

    // Direct corrupted localStorage should never throw on read
    mockStorage.set('partyarcade:profile', 'null');
    expect(getSavedProfile()).toEqual({ name: '', avatar: '🎮' });
  });
});
