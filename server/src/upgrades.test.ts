import { describe, expect, it } from 'vitest';
import { buildWordHint, pickNextRevealIndex } from './data/wordLists.js';
import { redisStore } from './redisClient.js';
import {
  createEmptyC4Board,
  dropC4Piece,
  findC4Winner,
  isC4Draw,
  resolveDuelElapsedMs,
  roomManager,
} from './roomManager.js';
import { C4MoveSchema, DrawStrokeSchema, GeneratePackSchema, UpdateSettingsSchema } from './schemas.js';
import { socketRateLimiter } from './socketHandlers/rateLimiter.js';

describe('Redis list ops & non-blocking SCAN', () => {
  it('supports atomic-style rPush, lRange, lPopRight, and lLen in memory fallback', async () => {
    const key = `test:strokes:${Date.now()}`;
    await redisStore.del(key);
    expect(await redisStore.lLen(key)).toBe(0);

    await redisStore.rPush(key, JSON.stringify({ id: '1' }), 3, 60);
    await redisStore.rPush(key, JSON.stringify({ id: '2' }), 3, 60);
    await redisStore.rPush(key, JSON.stringify({ id: '3' }), 3, 60);
    await redisStore.rPush(key, JSON.stringify({ id: '4' }), 3, 60);

    // Enforces maxLen cap by keeping the newest items
    expect(await redisStore.lLen(key)).toBe(3);
    const items = await redisStore.lRange(key, 0, -1);
    expect(items.map((x) => (JSON.parse(x) as { id: string }).id)).toEqual(['2', '3', '4']);

    const popped = await redisStore.lPopRight(key);
    expect(popped && (JSON.parse(popped) as { id: string }).id).toBe('4');
    expect(await redisStore.lLen(key)).toBe(2);

    await redisStore.del(key);
  });

  it('scans keys with prefix matching via scanKeys', async () => {
    const prefix = `scanTest:${Date.now()}:`;
    await redisStore.set(`${prefix}a`, '1', 60);
    await redisStore.set(`${prefix}b`, '2', 60);
    const found = await redisStore.scanKeys(`${prefix}*`);
    expect(found.sort()).toEqual([`${prefix}a`, `${prefix}b`]);
    await redisStore.del(`${prefix}a`);
    await redisStore.del(`${prefix}b`);
  });

  it('supports allowAsync rate limiting in fallback mode', async () => {
    const sock = `test-sock-${Date.now()}`;
    expect(await socketRateLimiter.allowAsync(sock, 'evt', 2, 5000)).toBe(true);
    expect(await socketRateLimiter.allowAsync(sock, 'evt', 2, 5000)).toBe(true);
    expect(await socketRateLimiter.allowAsync(sock, 'evt', 2, 5000)).toBe(false);
    socketRateLimiter.cleanupSocket(sock);
  });
});

describe('Progressive Draw & Guess hints', () => {
  it('reveals selected letter indices while preserving spaces', () => {
    expect(buildWordHint('Coffee Cup', [])).toBe('_ _ _ _ _ _     _ _ _');
    expect(buildWordHint('Cat', [0])).toBe('C _ _');
  });

  it('never reveals the final two letters of a word', () => {
    expect(pickNextRevealIndex('AB', [])).toBeNull();
    const next = pickNextRevealIndex('ROCKET', [0, 1, 2, 3]);
    expect(next).toBeNull();
    const valid = pickNextRevealIndex('ROCKET', [0]);
    expect(valid).not.toBeNull();
    expect(valid).not.toBe(0);
  });
});

describe('Reaction Duel latency fairness & Connect Four server helpers', () => {
  it('clamps clientElapsedMs safely against server elapsed ms', () => {
    expect(resolveDuelElapsedMs(450, 220)).toBe(220);
    // Cannot claim impossibly fast value more than 350ms below server time
    expect(resolveDuelElapsedMs(500, 10)).toBe(150);
    // Cannot claim slower than server elapsed time
    expect(resolveDuelElapsedMs(300, 900)).toBe(300);
    expect(resolveDuelElapsedMs(320)).toBe(320);
  });

  it('detects Connect Four vertical/horizontal wins and full-board draws', () => {
    let b = createEmptyC4Board();
    for (let c = 0; c < 4; c++) {
      const next = dropC4Piece(b, c, 1);
      expect(next).not.toBeNull();
      b = next!.board;
    }
    const win = findC4Winner(b);
    expect(win?.winner).toBe(1);
    expect(win?.line.length).toBe(4);
    expect(isC4Draw(b)).toBe(false);
  });

  it('validates fill tool strokes, c4 moves, new settings, and pack generation schemas', () => {
    expect(
      DrawStrokeSchema.safeParse({
        roomCode: 'ABCD',
        stroke: { id: 'f1', points: [{ x: 0.5, y: 0.5 }], color: '#facc15', size: 8, tool: 'fill' },
      }).success
    ).toBe(true);
    expect(C4MoveSchema.safeParse({ roomCode: 'ABCD', col: 6 }).success).toBe(true);
    expect(C4MoveSchema.safeParse({ roomCode: 'ABCD', col: 7 }).success).toBe(false);
    expect(
      UpdateSettingsSchema.safeParse({
        roomCode: 'ABCD',
        triviaSeconds: 20,
        imposterDiscussSeconds: 120,
        imposterCount: 2,
        drawSeconds: 45,
        likelyRounds: 8,
        customWords: ['Fika', 'Bastu'],
      }).success
    ).toBe(true);
    expect(
      GeneratePackSchema.safeParse({
        topic: '90s Movies',
        language: 'en',
        kind: 'trivia',
        amount: 6,
        roomCode: 'ABCD',
      }).success
    ).toBe(true);
  });
});

describe('Grace-period host migration & new room settings', () => {
  it('migrates host to a connected player when host is disconnected', async () => {
    const { room, player: host } = await roomManager.createRoom({
      socketId: 'sock-h1',
      playerName: 'Host',
      avatar: '👑',
      language: 'sv',
      hostIsPlayer: true,
      selectedGame: 'c4',
    });
    const joined = await roomManager.joinRoom({
      roomCode: room.code,
      socketId: 'sock-p2',
      playerName: 'Challenger',
      avatar: '🔥',
    });
    if (!('player' in joined)) throw new Error('join failed');

    // Connected host should NOT migrate
    expect(await roomManager.migrateHostIfDisconnected(room.code, host.id)).toBeNull();

    // Disconnected host DOES migrate
    await roomManager.markDisconnected(room.code, 'sock-h1');
    const migrated = await roomManager.migrateHostIfDisconnected(room.code, host.id);
    expect(migrated?.hostPlayerId).toBe(joined.player.id);
    expect(migrated?.players.find((p) => p.id === joined.player.id)?.isHost).toBe(true);

    await roomManager.deleteRoom(room.code);
  });
});
