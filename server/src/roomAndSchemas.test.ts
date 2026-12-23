import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';
import { ENGLISH_TRIVIA_BANK, SWEDISH_TRIVIA_BANK } from './data/triviaBank.js';
import {
  calculateDrawGuessPoints,
  calculateTriviaPoints,
  isGuessMatch,
  roomManager,
  tallyVotes,
} from './roomManager.js';
import {
  CreateRoomSchema,
  DrawStrokeSchema,
  OpenTdbResponseSchema,
  PlayerNameSchema,
  RoomCodeSchema,
  sanitizeText,
} from './schemas.js';

describe('Scoring helpers', () => {
  it('awards 0 points for wrong trivia answers', () => {
    expect(calculateTriviaPoints(false, 14000, 15000)).toBe(0);
  });

  it('awards between 500 and 1000 points based on answer speed', () => {
    expect(calculateTriviaPoints(true, 15000, 15000)).toBe(1000);
    expect(calculateTriviaPoints(true, 7500, 15000)).toBe(750);
    expect(calculateTriviaPoints(true, 0, 15000)).toBe(500);
  });

  it('awards higher points to earlier draw guessers and rewards the drawer', () => {
    const first = calculateDrawGuessPoints(0, 45000, 60000);
    const second = calculateDrawGuessPoints(1, 45000, 60000);
    expect(first.guesserPoints).toBeGreaterThan(second.guesserPoints);
    expect(first.drawerPoints).toBe(120);
  });

  it('matches guesses case-insensitively with normalized spaces', () => {
    expect(isGuessMatch('  kanelbulle ', 'Kanelbulle')).toBe(true);
    expect(isGuessMatch('coffee  cup', 'Coffee Cup')).toBe(true);
    expect(isGuessMatch('banan', 'äpple')).toBe(false);
  });
});

describe('Zod validation & sanitization', () => {
  it('validates and uppercases 4-char room codes', () => {
    expect(RoomCodeSchema.parse(' ab12 ')).toBe('AB12');
    expect(RoomCodeSchema.safeParse('ABC').success).toBe(false);
    expect(RoomCodeSchema.safeParse('ABCDE').success).toBe(false);
    expect(RoomCodeSchema.safeParse('AB$%').success).toBe(false);
  });

  it('sanitizes control characters and caps player names', () => {
    expect(sanitizeText('  Hello\u0000  World  ', 20)).toBe('Hello World');
    expect(PlayerNameSchema.parse('  SuperLongPlayerName123456  ').length).toBeLessThanOrEqual(18);
    expect(PlayerNameSchema.safeParse('   ').success).toBe(false);
  });

  it('validates CreateRoom payload defaults', () => {
    const parsed = CreateRoomSchema.parse({ playerName: 'Alice' });
    expect(parsed.language).toBe('sv');
    expect(parsed.hostIsPlayer).toBe(true);
    expect(parsed.selectedGame).toBe('trivia');
  });

  it('rejects out-of-range draw coordinates and invalid colors', () => {
    const valid = DrawStrokeSchema.safeParse({
      roomCode: 'ABCD',
      stroke: {
        id: 's1',
        points: [{ x: 0.2, y: 0.5 }],
        color: '#38bdf8',
        size: 6,
        tool: 'pen',
      },
    });
    expect(valid.success).toBe(true);

    const invalidCoord = DrawStrokeSchema.safeParse({
      roomCode: 'ABCD',
      stroke: {
        id: 's1',
        points: [{ x: 1.5, y: 0.5 }],
        color: '#38bdf8',
        size: 6,
        tool: 'pen',
      },
    });
    expect(invalidCoord.success).toBe(false);
  });

  it('validates Open Trivia DB API response schema', () => {
    const ok = OpenTdbResponseSchema.safeParse({
      response_code: 0,
      results: [
        {
          category: 'Science',
          type: 'multiple',
          difficulty: 'easy',
          question: 'What is H2O?',
          correct_answer: 'Water',
          incorrect_answers: ['Fire', 'Earth', 'Air'],
        },
      ],
    });
    expect(ok.success).toBe(true);
  });
});

describe('Trivia banks', () => {
  it('contains at least 30 curated questions for both Swedish and English', () => {
    expect(SWEDISH_TRIVIA_BANK.length).toBeGreaterThanOrEqual(30);
    expect(ENGLISH_TRIVIA_BANK.length).toBeGreaterThanOrEqual(30);
  });
});

describe('Session security & secret redaction', () => {
  it('never leaks sessionToken or socketId in public room state', async () => {
    const { room, player } = await roomManager.createRoom({
      socketId: 'sock-secret-1',
      playerName: 'HostUser',
      avatar: '🎮',
      language: 'sv',
      hostIsPlayer: true,
      selectedGame: 'trivia',
    });

    const publicState = roomManager.toPublicRoomState(room, player.id);
    const serialized = JSON.stringify(publicState);
    expect(serialized).not.toContain(player.sessionToken);
    expect(serialized).not.toContain('sock-secret-1');
    expect(serialized).not.toContain('sessionToken');
    expect(serialized).not.toContain('socketId');

    await roomManager.deleteRoom(room.code);
  });

  it('rejects reconnect attempts with wrong sessionToken and accepts valid token', async () => {
    const { room, player } = await roomManager.createRoom({
      socketId: 'sock-1',
      playerName: 'Alice',
      avatar: '🚀',
      language: 'en',
      hostIsPlayer: true,
      selectedGame: 'trivia',
    });

    const spoofed = await roomManager.reconnectPlayer(
      room.code,
      player.id,
      'invalid-token-value-1234567890',
      'sock-attacker'
    );
    expect(spoofed).toBeNull();

    const legit = await roomManager.reconnectPlayer(
      room.code,
      player.id,
      player.sessionToken,
      'sock-2'
    );
    expect(legit).not.toBeNull();
    expect(legit?.player.socketId).toBe('sock-2');

    await roomManager.deleteRoom(room.code);
  });
});

describe('Environment & key safety validation', () => {
  it('rejects VITE_* variables that look like secrets', () => {
    expect(() =>
      loadConfig({ NODE_ENV: 'development', VITE_LLM_API_KEY: 'should-fail' })
    ).toThrow(/VITE_/);
  });

  it('rejects wildcard CORS and non-HTTPS trivia URL in production', () => {
    expect(() =>
      loadConfig({ NODE_ENV: 'production', CORS_ORIGIN: '*' })
    ).toThrow(/CORS_ORIGIN/);

    expect(() =>
      loadConfig({ NODE_ENV: 'production', TRIVIA_API_URL: 'http://opentdb.com/api.php' })
    ).toThrow(/HTTPS/);
  });

  it('rejects invalid REDIS_URL protocols and enforces rediss:// when REQUIRE_REDIS_TLS=true', () => {
    expect(() =>
      loadConfig({ NODE_ENV: 'development', REDIS_URL: 'http://localhost:6379' })
    ).toThrow(/REDIS_URL/);

    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        REDIS_URL: 'redis://localhost:6379',
        REQUIRE_REDIS_TLS: 'true',
      })
    ).toThrow(/rediss:\/\//);

    const tlsOk = loadConfig({
      NODE_ENV: 'production',
      CORS_ORIGIN: 'https://partyarcade.example.com',
      REDIS_URL: 'rediss://default:secret@redis.example.com:6379',
      REQUIRE_REDIS_TLS: 'true',
    });
    expect(tlsOk.redisUrl).toContain('rediss://');
  });

  it('migrates host on explicit leave and deletes empty rooms', async () => {
    const { room, player: host } = await roomManager.createRoom({
      socketId: 'sock-host',
      playerName: 'Host',
      avatar: '👑',
      language: 'sv',
      hostIsPlayer: true,
      selectedGame: 'trivia',
    });

    const joined = await roomManager.joinRoom({
      roomCode: room.code,
      socketId: 'sock-guest',
      playerName: 'Guest',
      avatar: '🚀',
    });
    expect('player' in joined).toBe(true);
    if (!('player' in joined)) return;

    const afterHostLeft = await roomManager.removePlayer(room.code, host.id, 'sock-host');
    expect(afterHostLeft.deleted).toBe(false);
    expect(afterHostLeft.room?.hostPlayerId).toBe(joined.player.id);
    expect(afterHostLeft.room?.players[0].isHost).toBe(true);

    const afterGuestLeft = await roomManager.removePlayer(room.code, joined.player.id, 'sock-guest');
    expect(afterGuestLeft.deleted).toBe(true);
    expect(await roomManager.getRoom(room.code)).toBeNull();
  });

  it('tallies votes accurately for Imposter and Most Likely To including ties', () => {
    const clear = tallyVotes({ p1: 'alice', p2: 'alice', p3: 'bob' });
    expect(clear.isTie).toBe(false);
    expect(clear.topId).toBe('alice');
    expect(clear.winnerIds).toEqual(['alice']);
    expect(clear.counts).toEqual({ alice: 2, bob: 1 });

    const tie = tallyVotes({ p1: 'alice', p2: 'bob' });
    expect(tie.isTie).toBe(true);
    expect(tie.topId).toBeNull();
    expect(tie.winnerIds.sort()).toEqual(['alice', 'bob']);

    const empty = tallyVotes({});
    expect(empty.winnerIds).toEqual([]);
    expect(empty.topId).toBeNull();
  });

  it('only allows host to kick another player and blocks self-kick', async () => {
    const { room, player: host } = await roomManager.createRoom({
      socketId: 'sock-h',
      playerName: 'Host',
      avatar: '👑',
      language: 'en',
      hostIsPlayer: true,
      selectedGame: 'likely',
    });
    const joined = await roomManager.joinRoom({
      roomCode: room.code,
      socketId: 'sock-g',
      playerName: 'Guest',
      avatar: '👾',
    });
    if (!('player' in joined)) throw new Error('Expected guest join');

    // Non-host rejected
    const unauthorized = await roomManager.kickPlayer(room.code, joined.player.id, 'sock-g', host.id);
    expect(unauthorized.kickedSocketId).toBeNull();

    // Host self-kick ignored
    const selfKick = await roomManager.kickPlayer(room.code, host.id, 'sock-h', host.id);
    expect(selfKick.kickedSocketId).toBeNull();

    // Host kicks guest successfully
    const kicked = await roomManager.kickPlayer(room.code, host.id, 'sock-h', joined.player.id);
    expect(kicked.kickedSocketId).toBe('sock-g');
    expect(kicked.room?.players.length).toBe(1);

    await roomManager.deleteRoom(room.code);
  });
});
