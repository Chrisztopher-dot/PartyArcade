import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';
import { isBluffTruthMatch } from './data/bluffPrompts.js';
import { validateBombWord } from './data/bombData.js';
import { buildWordHint } from './data/wordLists.js';
import { isGuessMatch, roomManager } from './roomManager.js';
import { BombSubmitSchema, GeneratePackSchema, ImposterStartVotingSchema, sanitizeText, SharePackSchema } from './schemas.js';
import { stripJsonCodeFences } from './services/customPackService.js';
import { scrubExtra, scrubSensitiveText } from './services/sentry.js';
import { decodeHtmlEntities, fetchTriviaQuestions } from './services/triviaService.js';
import { assertSafeExternalUrl } from './utils/safeFetch.js';

describe('QA regression suite — backend config, data & room invariants', () => {
  it('treats empty optional env vars from .env.example as undefined', () => {
    const cfg = loadConfig({
      NODE_ENV: 'development',
      PORT: '',
      CORS_ORIGIN: '',
      REDIS_URL: '',
      CONTENT_FEED_URL: '',
      LLM_API_URL: '',
      LLM_MODEL: '',
      LLM_API_KEY: '',
      SENTRY_DSN: '',
    });
    expect(cfg.port).toBe(3001);
    expect(cfg.redisUrl).toBeUndefined();
    expect(cfg.contentFeedUrl).toBeUndefined();
    expect(cfg.llmApiUrl).toBeUndefined();
    expect(cfg.llmModel).toBeUndefined();
  });

  it('decodes named, decimal, and hex HTML entities in a single pass without double-unescaping', () => {
    expect(decodeHtmlEntities('Rock &amp; Roll &mdash; 100&deg; &#x27;OK&#x27; &#65;')).toBe(
      "Rock & Roll — 100° 'OK' A"
    );
    expect(decodeHtmlEntities('&amp;lt;script&amp;gt;')).toBe('&lt;script&gt;');
  });

  it('honors Swedish trivia category & difficulty strictly when local bank has enough matches', async () => {
    const res = await fetchTriviaQuestions('sv', 2, 'geography', 'easy', 'QASV');
    expect(res.questions.length).toBe(2);
    expect(res.questions.every((q) => q.category === 'geography')).toBe(true);
    expect(res.questions.every((q) => q.difficulty === 'easy')).toBe(true);
    for (const q of res.questions) {
      expect(q.options.length).toBe(4);
      expect(q.correctIndex).toBeGreaterThanOrEqual(0);
      expect(q.correctIndex).toBeLessThan(4);
    }
  });

  it('validates Word Bomb accented Swedish words, hyphen compounds, and rejects leading/double hyphens', () => {
    expect(validateBombWord('idé', 'DE', 'sv', []).ok).toBe(false); // é != e for DE combo
    expect(validateBombWord('idé', 'ID', 'sv', []).ok).toBe(true);
    expect(validateBombWord('glass-strut', 'ST', 'sv', []).ok).toBe(true);
    expect(validateBombWord('---st---a', 'ST', 'sv', [])).toEqual({
      ok: false,
      reason: 'INVALID_CHARS',
    });
    expect(BombSubmitSchema.safeParse({ roomCode: 'ABCD', word: 'a' }).success).toBe(true);
  });

  it('matches Bluff answers against truth ignoring leading EN/SV articles', () => {
    expect(isBluffTruthMatch('unicorn', 'A unicorn')).toBe(true);
    expect(isBluffTruthMatch('Ett paket tuggummi', 'paket tuggummi')).toBe(true);
    expect(isBluffTruthMatch('gurka', 'Gurka')).toBe(true);
    expect(isBluffTruthMatch('banan', 'Gurka')).toBe(false);
  });

  it('preserves hyphens in Draw & Guess hints and matches guesses ignoring hyphens', () => {
    expect(buildWordHint('Wi-Fi', new Set())).toBe('_ _ - _ _');
    expect(isGuessMatch('wifi', 'Wi-Fi')).toBe(true);
    expect(isGuessMatch('wi fi router', 'Wi-Fi-router')).toBe(true);
  });

  it('enforces SharePackSchema kind matching and ImposterStartVotingSchema force flag', () => {
    expect(
      SharePackSchema.safeParse({ language: 'sv', kind: 'draw', words: ['Fika'] }).success
    ).toBe(true);
    expect(
      SharePackSchema.safeParse({ language: 'sv', kind: 'trivia', words: ['Fika'] }).success
    ).toBe(false);
    expect(
      ImposterStartVotingSchema.parse({ roomCode: 'ABCD', force: false }).force
    ).toBe(false);
  });

  it('hides Imposter secret word from spectators and marks own Bluff options with isOwn', async () => {
    const { room, player: host } = await roomManager.createRoom({
      socketId: 'sock-qa-h',
      playerName: 'Host',
      avatar: '🎮',
      language: 'sv',
      hostIsPlayer: true,
      selectedGame: 'imposter',
    });
    const joinSpec = await roomManager.joinRoom({
      roomCode: room.code,
      socketId: 'sock-qa-s',
      playerName: 'Spectator',
      avatar: '👀',
      asSpectator: true,
    });
    expect('player' in joinSpec).toBe(true);
    if (!('player' in joinSpec)) return;

    const latestRoom = (await roomManager.getRoom(room.code))!;
    latestRoom.phase = 'playing';
    latestRoom.gameState = {
      type: 'imposter',
      stage: 'discuss',
      round: 1,
      category: 'Mat',
      secretWord: 'Kanelbulle',
      imposterId: host.id,
      imposterIds: [host.id],
      firstSpeakerId: host.id,
      votes: {},
      readyToVote: [],
      endsAt: Date.now() + 30_000,
      eliminatedId: null,
      imposterWon: null,
    };

    const specView = roomManager.toPublicRoomState(latestRoom, joinSpec.player.id);
    expect(specView.gameState?.type).toBe('imposter');
    if (specView.gameState?.type === 'imposter') {
      expect(specView.gameState.secretWord).toBeNull();
    }

    latestRoom.gameState = {
      type: 'bluff',
      stage: 'vote',
      round: 1,
      totalRounds: 3,
      prompts: [],
      question: 'Test?',
      truth: 'Real Answer',
      submissions: { [host.id]: 'My Fake Answer' },
      options: [
        { id: 'opt-1', text: 'Real Answer', isTruth: true, authorIds: [] },
        { id: 'opt-2', text: 'My Fake Answer', isTruth: false, authorIds: [host.id] },
      ],
      votes: {},
      roundPoints: {},
      endsAt: Date.now() + 30_000,
    };

    const hostBluffView = roomManager.toPublicRoomState(latestRoom, host.id);
    if (hostBluffView.gameState?.type === 'bluff') {
      const ownOpt = hostBluffView.gameState.options.find((o) => o.id === 'opt-2');
      const truthOpt = hostBluffView.gameState.options.find((o) => o.id === 'opt-1');
      expect(ownOpt?.isOwn).toBe(true);
      expect(truthOpt?.isOwn).toBe(false);
    }

    await roomManager.deleteRoom(room.code);
  });

  it('migrates TV host to a playing contestant (flipping hostIsPlayer), deduplicates 18-char names, promotes auto-spectators, and caps rooms at 32', async () => {
    const { room, player: tvHost } = await roomManager.createRoom({
      socketId: 'sock-tv',
      playerName: 'LivingRoomTV',
      avatar: '📺',
      language: 'en',
      hostIsPlayer: false,
      selectedGame: 'trivia',
    });

    const p1 = await roomManager.joinRoom({
      roomCode: room.code,
      socketId: 'sock-p1',
      playerName: '123456789012345678',
      avatar: '🚀',
    });
    const p2 = await roomManager.joinRoom({
      roomCode: room.code,
      socketId: 'sock-p2',
      playerName: '123456789012345678',
      avatar: '🦊',
    });
    expect('player' in p1 && 'player' in p2).toBe(true);
    if (!('player' in p1) || !('player' in p2)) return;
    expect(p1.player.name).not.toBe(p2.player.name);
    expect(p2.player.name.length).toBeLessThanOrEqual(18);

    // Join mid-game as auto-spectator and verify promotion on lobby return
    const latestBeforeLate = (await roomManager.getRoom(room.code))!;
    latestBeforeLate.phase = 'playing';
    await roomManager.saveRoom(latestBeforeLate);
    const lateJoin = await roomManager.joinRoom({
      roomCode: room.code,
      socketId: 'sock-late',
      playerName: 'LateJoiner',
      avatar: '⚡',
    });
    expect('player' in lateJoin).toBe(true);
    if (!('player' in lateJoin)) return;
    expect(lateJoin.player.isSpectator).toBe(true);
    expect(lateJoin.player.autoSpectator).toBe(true);

    // Removing TV host transfers host to a connected playing contestant and flips hostIsPlayer=true
    const afterTvLeave = await roomManager.removePlayer(room.code, tvHost.id, 'sock-tv');
    expect(afterTvLeave.room?.hostPlayerId).toBe(p1.player.id);
    expect(afterTvLeave.room?.settings.hostIsPlayer).toBe(true);

    const updatedRoom = afterTvLeave.room!;
    roomManager.promoteAutoSpectators(updatedRoom);
    const promoted = updatedRoom.players.find((p) => p.id === lateJoin.player.id);
    expect(promoted?.isSpectator).toBe(false);
    expect(promoted?.autoSpectator).toBe(false);

    // Fill room up to 32 participants and assert 33rd is rejected with ROOM_FULL
    for (let i = updatedRoom.players.length; i < 32; i++) {
      const res = await roomManager.joinRoom({
        roomCode: room.code,
        socketId: `sock-fill-${i}`,
        playerName: `Player${i}`,
        avatar: '🎮',
      });
      expect('player' in res).toBe(true);
    }
    const overflow = await roomManager.joinRoom({
      roomCode: room.code,
      socketId: 'sock-overflow',
      playerName: 'OverflowUser',
      avatar: '🎮',
    });
    expect('error' in overflow && overflow.error).toBe('ROOM_FULL');

    await roomManager.deleteRoom(room.code);
  });

  it('enforces SSRF guards, telemetry deep-redaction, customWords secret projection, BiDi stripping, and linear fence stripping', async () => {
    // SSRF guard blocks metadata, loopback & RFC1918 targets in production
    expect(() => assertSafeExternalUrl(new URL('https://169.254.169.254/latest/meta-data'), true, 'TEST')).toThrow();
    expect(() => assertSafeExternalUrl(new URL('https://127.0.0.1/admin'), true, 'TEST')).toThrow();
    expect(() => assertSafeExternalUrl(new URL('https://10.0.0.5/internal'), true, 'TEST')).toThrow();
    expect(() => assertSafeExternalUrl(new URL('https://opentdb.com/api.php'), true, 'TEST')).not.toThrow();

    // Sentry scrubbing redacts JSON-quoted tokens and truncates objects deeper than depth 3
    expect(scrubSensitiveText('{"sessionToken": "superSecretToken123456"}')).not.toContain('superSecretToken123456');
    const deep = scrubExtra({ a: { b: { c: { d: { sessionToken: 'leaked123456' } } } } });
    expect(JSON.stringify(deep)).not.toContain('leaked123456');
    expect(JSON.stringify(deep)).toContain('[TRUNCATED]');

    // GeneratePackSchema requires roomCode so anonymous unauthenticated callers cannot drain LLM quota
    expect(GeneratePackSchema.safeParse({ topic: 'Movies', language: 'en', kind: 'trivia' }).success).toBe(false);
    expect(GeneratePackSchema.safeParse({ topic: 'Movies', language: 'en', kind: 'trivia', roomCode: 'AB12' }).success).toBe(true);

    // BiDi override characters are stripped from user text
    expect(sanitizeText('Alice\u202Eevil', 20)).toBe('Aliceevil');

    // Linear-time code fence stripper does not backtrack on huge unclosed fences
    const hugeUnclosed = '```json\n' + ' '.repeat(50_000);
    const t0 = performance.now();
    expect(stripJsonCodeFences(hugeUnclosed).startsWith('```json')).toBe(true);
    expect(performance.now() - t0).toBeLessThan(50);

    // customWords are hidden from non-hosts and hidden during active gameplay
    const { room, player: host } = await roomManager.createRoom({
      socketId: 'sock-sec-h',
      playerName: 'SecHost',
      avatar: '🎮',
      language: 'sv',
      hostIsPlayer: true,
      selectedGame: 'imposter',
    });
    const guest = await roomManager.joinRoom({
      roomCode: room.code,
      socketId: 'sock-sec-g',
      playerName: 'SecGuest',
      avatar: '🚀',
    });
    expect('player' in guest).toBe(true);
    if (!('player' in guest)) return;

    const updated = (await roomManager.updateSettings(room.code, host.id, {
      customWords: ['HemligtOrd1', 'HemligtOrd2'],
    }))!;
    expect(roomManager.toPublicRoomState(updated, host.id).settings.customWords).toEqual(['HemligtOrd1', 'HemligtOrd2']);
    expect(roomManager.toPublicRoomState(updated, guest.player.id).settings.customWords).toEqual([]);
    updated.phase = 'playing';
    expect(roomManager.toPublicRoomState(updated, host.id).settings.customWords).toEqual([]);

    await roomManager.deleteRoom(room.code);
  });

  it('normalizes decomposed Unicode (NFD) å/ä/ö across Draw, Bluff, and Word Bomb and restores hostIsPlayer on promotion', async () => {
    expect(isGuessMatch('ba\u030At', 'båt')).toBe(true);
    expect(validateBombWord('ba\u030At', 'BÅ', 'sv', []).ok).toBe(true);
    expect(isBluffTruthMatch('a\u030Apel', 'åpel')).toBe(true);

    const { room, player: host } = await roomManager.createRoom({
      socketId: 'sock-promo-h',
      playerName: 'PromoHost',
      avatar: '🎮',
      language: 'sv',
      hostIsPlayer: false,
      selectedGame: 'trivia',
    });
    room.phase = 'playing';
    await roomManager.saveRoom(room);
    const late = await roomManager.joinRoom({
      roomCode: room.code,
      socketId: 'sock-promo-late',
      playerName: 'LateJoiner',
      avatar: '🦊',
    });
    expect('player' in late).toBe(true);
    if (!('player' in late)) return;

    await roomManager.removePlayer(room.code, host.id, 'sock-promo-h');
    const afterLeave = await roomManager.getRoom(room.code);
    expect(afterLeave).not.toBeNull();
    if (!afterLeave) return;
    expect(afterLeave.hostPlayerId).toBe(late.player.id);
    expect(afterLeave.settings.hostIsPlayer).toBe(false);

    afterLeave.phase = 'lobby';
    roomManager.promoteAutoSpectators(afterLeave);
    expect(afterLeave.settings.hostIsPlayer).toBe(true);
    expect(afterLeave.players.find((p) => p.id === late.player.id)?.isSpectator).toBe(false);

    await roomManager.deleteRoom(room.code);
  });
});
