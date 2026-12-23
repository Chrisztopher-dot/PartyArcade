import crypto from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import { MOST_LIKELY_PROMPTS } from '../data/likelyPrompts.js';
import { buildWordHint } from '../data/wordLists.js';
import { getRemoteContentPack } from '../services/contentPackService.js';
import { pickFreshDrawWord, pickFreshImposterWord, pickFreshItems } from '../services/contentRotation.js';
import { logger } from '../logger.js';
import {
  calculateDrawGuessPoints,
  calculateTriviaPoints,
  isGuessMatch,
  roomManager,
  tallyVotes,
} from '../roomManager.js';
import {
  CreateRoomSchema,
  DrawGuessSchema,
  DrawStrokeSchema,
  ImposterVoteSchema,
  JoinRoomSchema,
  KickPlayerSchema,
  ReactionSchema,
  ReconnectRoomSchema,
  RoomActionSchema,
  StartGameSchema,
  TriviaAnswerSchema,
  UpdateSettingsSchema,
} from '../schemas.js';
import { fetchTriviaQuestions } from '../services/triviaService.js';
import type {
  DrawGameState,
  DuelGameState,
  ImposterGameState,
  LikelyGameState,
  Room,
  TriviaGameState,
} from '../types.js';
import { socketRateLimiter } from './rateLimiter.js';

const TRIVIA_QUESTION_MS = 15_000;
const TRIVIA_REVEAL_MS = 4_000;
const IMPOSTER_REVEAL_MS = 5_000;
const IMPOSTER_DISCUSS_MS = 90_000;
const IMPOSTER_VOTE_MS = 30_000;
const DRAW_ROUND_MS = 60_000;
const DRAW_REVEAL_MS = 5_000;
const LIKELY_VOTE_MS = 20_000;
const LIKELY_REVEAL_MS = 5_000;
const DUEL_REVEAL_MS = 3_800;
const DUEL_GO_WINDOW_MS = 4_000;

interface SocketMeta {
  roomCode?: string;
  playerId?: string;
}

const roomTimers = new Map<string, NodeJS.Timeout>();

function clearRoomTimer(roomCode: string): void {
  const existing = roomTimers.get(roomCode);
  if (existing) {
    clearTimeout(existing);
    roomTimers.delete(roomCode);
  }
}

function scheduleRoomTimer(roomCode: string, ms: number, fn: () => Promise<void>): void {
  clearRoomTimer(roomCode);
  const timer = setTimeout(() => {
    roomTimers.delete(roomCode);
    fn().catch((err) => logger.error({ roomCode, err }, 'Room timer callback failed'));
  }, ms);
  roomTimers.set(roomCode, timer);
}

/** Broadcast personalized room state to every connected member in the room. */
function emitRoomState(io: Server, room: Room): void {
  for (const player of room.players) {
    if (!player.connected) continue;
    io.to(player.socketId).emit('room:state', roomManager.toPublicRoomState(room, player.id));
  }
}

function getActiveContestants(room: Room) {
  return room.players.filter((p) => !p.isSpectator);
}

async function advanceTrivia(io: Server, roomCode: string): Promise<void> {
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'trivia') return;
  const gs = room.gameState;

  if (gs.stage === 'question') {
    gs.stage = 'reveal';
    gs.roundEndsAt = Date.now() + TRIVIA_REVEAL_MS;
    await roomManager.saveRoom(room);
    emitRoomState(io, room);
    scheduleRoomTimer(roomCode, TRIVIA_REVEAL_MS, () => advanceTrivia(io, roomCode));
    return;
  }

  if (gs.stage === 'reveal') {
    if (gs.round >= gs.totalRounds) {
      gs.stage = 'podium';
      room.phase = 'results';
      gs.currentQuestion = null;
      gs.correctIndex = null;
      gs.roundEndsAt = 0;
      await roomManager.saveRoom(room);
      emitRoomState(io, room);
      logger.info({ roomCode }, 'Trivia game finished');
      return;
    }

    gs.round += 1;
    const nextQ = gs.questions[gs.round - 1];
    gs.stage = 'question';
    gs.currentQuestion = {
      id: nextQ.id,
      category: nextQ.category,
      difficulty: nextQ.difficulty,
      question: nextQ.question,
      options: nextQ.options,
      source: nextQ.source,
    };
    gs.correctIndex = nextQ.correctIndex;
    gs.answers = {};
    gs.roundStartedAt = Date.now();
    gs.roundEndsAt = gs.roundStartedAt + TRIVIA_QUESTION_MS;
    await roomManager.saveRoom(room);
    emitRoomState(io, room);
    scheduleRoomTimer(roomCode, TRIVIA_QUESTION_MS, () => advanceTrivia(io, roomCode));
  }
}

async function advanceImposter(io: Server, roomCode: string): Promise<void> {
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'imposter') return;
  const gs = room.gameState;

  if (gs.stage === 'reveal') {
    gs.stage = 'discuss';
    gs.endsAt = Date.now() + IMPOSTER_DISCUSS_MS;
    await roomManager.saveRoom(room);
    emitRoomState(io, room);
    scheduleRoomTimer(roomCode, IMPOSTER_DISCUSS_MS, () => advanceImposter(io, roomCode));
    return;
  }

  if (gs.stage === 'discuss') {
    gs.stage = 'vote';
    gs.endsAt = Date.now() + IMPOSTER_VOTE_MS;
    await roomManager.saveRoom(room);
    emitRoomState(io, room);
    scheduleRoomTimer(roomCode, IMPOSTER_VOTE_MS, () => finalizeImposterVote(io, roomCode));
  }
}

async function finalizeImposterVote(io: Server, roomCode: string): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'imposter') return;
  const gs = room.gameState;
  if (gs.stage === 'results') return;

  const { topId: eliminatedId } = tallyVotes(gs.votes);

  const imposterWon = eliminatedId !== gs.imposterId;
  gs.eliminatedId = eliminatedId;
  gs.imposterWon = imposterWon;
  gs.wordRevealed = true;
  gs.stage = 'results';
  gs.endsAt = 0;
  room.phase = 'results';

  const contestants = getActiveContestants(room);
  for (const p of contestants) {
    if (p.id === gs.imposterId) {
      if (imposterWon) {
        p.score += 700;
        p.stats.imposterWins += 1;
      }
    } else if (!imposterWon) {
      p.score += gs.votes[p.id] === gs.imposterId ? 450 : 250;
      p.stats.imposterWins += 1;
    }
  }

  await roomManager.saveRoom(room);
  emitRoomState(io, room);
  logger.info({ roomCode, imposterWon, eliminatedId }, 'Imposter round finalized');
}

async function advanceDraw(io: Server, roomCode: string): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'draw') return;
  const gs = room.gameState;

  if (gs.stage === 'drawing') {
    gs.stage = 'roundEnd';
    gs.endsAt = Date.now() + DRAW_REVEAL_MS;
    await roomManager.saveRoom(room);
    emitRoomState(io, room);
    scheduleRoomTimer(roomCode, DRAW_REVEAL_MS, () => advanceDraw(io, roomCode));
    return;
  }

  if (gs.stage === 'roundEnd') {
    if (gs.round >= gs.totalRounds) {
      gs.stage = 'podium';
      gs.endsAt = 0;
      room.phase = 'results';
      await roomManager.saveRoom(room);
      emitRoomState(io, room);
      logger.info({ roomCode }, 'Draw & Guess game finished');
      return;
    }

    gs.round += 1;
    const nextDrawerId = gs.drawerOrder[(gs.round - 1) % gs.drawerOrder.length];
    const remotePack = await getRemoteContentPack();
    const pick = await pickFreshDrawWord(
      roomCode,
      room.settings.language,
      remotePack.drawWords[room.settings.language]
    );

    gs.stage = 'drawing';
    gs.currentDrawerId = nextDrawerId;
    gs.secretWord = pick.word;
    gs.hint = buildWordHint(pick.word);
    gs.category = pick.category;
    gs.strokes = [];
    gs.guesses = [];
    gs.correctGuessers = [];
    gs.roundStartedAt = Date.now();
    gs.endsAt = gs.roundStartedAt + DRAW_ROUND_MS;

    await roomManager.saveRoom(room);
    emitRoomState(io, room);
    scheduleRoomTimer(roomCode, DRAW_ROUND_MS, () => advanceDraw(io, roomCode));
  }
}

async function finalizeLikelyVote(io: Server, roomCode: string): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'likely') return;
  const gs = room.gameState;
  if (gs.stage !== 'vote') return;

  const { winnerIds: winners } = tallyVotes(gs.votes);

  for (const p of getActiveContestants(room)) {
    if (winners.includes(p.id)) {
      p.score += 300;
    } else if (gs.votes[p.id] && winners.includes(gs.votes[p.id])) {
      p.score += 100; // Bonus for matching the room consensus
    }
  }

  gs.winnerIds = winners;
  gs.stage = 'reveal';
  gs.endsAt = Date.now() + LIKELY_REVEAL_MS;
  await roomManager.saveRoom(room);
  emitRoomState(io, room);
  scheduleRoomTimer(roomCode, LIKELY_REVEAL_MS, () => advanceLikely(io, roomCode));
}

async function advanceLikely(io: Server, roomCode: string): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'likely') return;
  const gs = room.gameState;

  if (gs.stage === 'vote') {
    await finalizeLikelyVote(io, roomCode);
    return;
  }

  if (gs.stage === 'reveal') {
    if (gs.round >= gs.totalRounds) {
      gs.stage = 'podium';
      gs.endsAt = 0;
      room.phase = 'results';
      await roomManager.saveRoom(room);
      emitRoomState(io, room);
      return;
    }

    gs.round += 1;
    gs.stage = 'vote';
    gs.currentPrompt = gs.prompts[gs.round - 1];
    gs.votes = {};
    gs.winnerIds = [];
    gs.endsAt = Date.now() + LIKELY_VOTE_MS;
    await roomManager.saveRoom(room);
    emitRoomState(io, room);
    scheduleRoomTimer(roomCode, LIKELY_VOTE_MS, () => finalizeLikelyVote(io, roomCode));
  }
}

async function triggerDuelGo(io: Server, roomCode: string): Promise<void> {
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'duel') return;
  const gs = room.gameState;
  if (gs.stage !== 'wait') return;

  gs.stage = 'go';
  gs.goAt = Date.now();
  await roomManager.saveRoom(room);
  emitRoomState(io, room);
  scheduleRoomTimer(roomCode, DUEL_GO_WINDOW_MS, () => finishDuelRound(io, roomCode));
}

async function finishDuelRound(io: Server, roomCode: string): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'duel') return;
  const gs = room.gameState;
  if (gs.stage !== 'go') return;

  gs.stage = 'reveal';
  await roomManager.saveRoom(room);
  emitRoomState(io, room);
  scheduleRoomTimer(roomCode, DUEL_REVEAL_MS, () => advanceDuel(io, roomCode));
}

async function advanceDuel(io: Server, roomCode: string): Promise<void> {
  clearRoomTimer(roomCode);
  const room = await roomManager.getRoom(roomCode);
  if (!room || !room.gameState || room.gameState.type !== 'duel') return;
  const gs = room.gameState;

  if (gs.round >= gs.totalRounds) {
    gs.stage = 'podium';
    room.phase = 'results';
    await roomManager.saveRoom(room);
    emitRoomState(io, room);
    return;
  }

  gs.round += 1;
  gs.stage = 'wait';
  gs.goAt = 0;
  gs.roundWinnerId = null;
  gs.results = {};
  await roomManager.saveRoom(room);
  emitRoomState(io, room);
  const delayMs = 2000 + crypto.randomInt(0, 3000);
  scheduleRoomTimer(roomCode, delayMs, () => triggerDuelGo(io, roomCode));
}

export function registerSocketHandlers(io: Server): void {
  io.on('connection', (socket: Socket) => {
    const meta: SocketMeta = {};
    logger.debug({ socketId: socket.id }, 'Socket connected');

    const fail = (ack: unknown, error: string) => {
      if (typeof ack === 'function') ack({ ok: false, error });
    };

    socket.on('room:create', async (payload, ack) => {
      if (!socketRateLimiter.allow(socket.id, 'room:create', 5, 10_000)) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = CreateRoomSchema.safeParse(payload);
      if (!parsed.success) return fail(ack, parsed.error.issues[0]?.message || 'INVALID_PAYLOAD');

      const { room, player } = await roomManager.createRoom({
        socketId: socket.id,
        playerName: parsed.data.playerName,
        avatar: parsed.data.avatar ?? '🎮',
        language: parsed.data.language,
        hostIsPlayer: parsed.data.hostIsPlayer,
        selectedGame: parsed.data.selectedGame,
      });

      meta.roomCode = room.code;
      meta.playerId = player.id;
      await socket.join(room.code);

      if (typeof ack === 'function') {
        ack({
          ok: true,
          roomCode: room.code,
          playerId: player.id,
          sessionToken: player.sessionToken,
          state: roomManager.toPublicRoomState(room, player.id),
        });
      }
      emitRoomState(io, room);
    });

    socket.on('room:join', async (payload, ack) => {
      if (!socketRateLimiter.allow(socket.id, 'room:join', 8, 10_000)) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = JoinRoomSchema.safeParse(payload);
      if (!parsed.success) return fail(ack, parsed.error.issues[0]?.message || 'INVALID_PAYLOAD');

      const result = await roomManager.joinRoom({
        roomCode: parsed.data.roomCode,
        socketId: socket.id,
        playerName: parsed.data.playerName,
        avatar: parsed.data.avatar ?? '👾',
        asSpectator: parsed.data.asSpectator,
      });

      if ('error' in result && !('room' in result)) {
        return fail(ack, result.error);
      }

      const { room, player } = result as { room: Room; player: NonNullable<Room['players'][number]> };
      meta.roomCode = room.code;
      meta.playerId = player.id;
      await socket.join(room.code);

      if (typeof ack === 'function') {
        ack({
          ok: true,
          roomCode: room.code,
          playerId: player.id,
          sessionToken: player.sessionToken,
          isSpectator: player.isSpectator,
          state: roomManager.toPublicRoomState(room, player.id),
        });
      }
      emitRoomState(io, room);
    });

    socket.on('room:reconnect', async (payload, ack) => {
      if (!socketRateLimiter.allow(socket.id, 'room:reconnect', 6, 10_000)) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = ReconnectRoomSchema.safeParse(payload);
      if (!parsed.success) return fail(ack, 'INVALID_PAYLOAD');

      const result = await roomManager.reconnectPlayer(
        parsed.data.roomCode,
        parsed.data.playerId,
        parsed.data.sessionToken,
        socket.id
      );
      if (!result) return fail(ack, 'SESSION_EXPIRED');

      meta.roomCode = result.room.code;
      meta.playerId = result.player.id;
      await socket.join(result.room.code);

      if (typeof ack === 'function') {
        ack({
          ok: true,
          roomCode: result.room.code,
          playerId: result.player.id,
          state: roomManager.toPublicRoomState(result.room, result.player.id),
        });
      }
      emitRoomState(io, result.room);
    });

    socket.on('room:updateSettings', async (payload, ack) => {
      if (!socketRateLimiter.allow(socket.id, 'room:updateSettings', 15, 5_000)) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = UpdateSettingsSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const existing = await roomManager.getRoom(parsed.data.roomCode);
      const actor = existing?.players.find((p) => p.id === meta.playerId);
      if (!existing || !actor || actor.socketId !== socket.id) return fail(ack, 'FORBIDDEN');

      const room = await roomManager.updateSettings(parsed.data.roomCode, meta.playerId, parsed.data);
      if (!room) return fail(ack, 'FORBIDDEN');

      emitRoomState(io, room);
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('room:returnToLobby', async (payload, ack) => {
      if (!socketRateLimiter.allow(socket.id, 'room:returnToLobby', 5, 5_000)) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = RoomActionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      const actor = room?.players.find((p) => p.id === meta.playerId);
      if (!room || !actor || actor.socketId !== socket.id || room.hostPlayerId !== meta.playerId) {
        return fail(ack, 'FORBIDDEN');
      }

      clearRoomTimer(room.code);
      room.phase = 'lobby';
      room.gameState = null;
      await roomManager.saveRoom(room);
      emitRoomState(io, room);
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('room:startGame', async (payload, ack) => {
      if (!socketRateLimiter.allow(socket.id, 'room:startGame', 5, 10_000)) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = StartGameSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      const actor = room?.players.find((p) => p.id === meta.playerId);
      if (!room || !actor || actor.socketId !== socket.id || room.hostPlayerId !== meta.playerId) {
        return fail(ack, 'FORBIDDEN');
      }

      const game = parsed.data.game ?? room.selectedGame;
      const contestants = getActiveContestants(room);

      if (game === 'trivia' && contestants.length < 1) return fail(ack, 'NEED_MORE_PLAYERS');
      if (game === 'duel' && contestants.length < 1) return fail(ack, 'NEED_MORE_PLAYERS');
      if (game === 'imposter' && contestants.length < 3) return fail(ack, 'NEED_3_PLAYERS');
      if ((game === 'draw' || game === 'likely') && contestants.length < 2) return fail(ack, 'NEED_2_PLAYERS');

      room.selectedGame = game;
      room.phase = 'playing';
      room.gamesPlayed = (room.gamesPlayed ?? 0) + 1;

      // Tournament mode preserves cumulative player scores across games!
      if (!room.settings.tournamentMode) {
        for (const p of contestants) {
          p.score = 0;
          p.streak = 0;
        }
      }

      if (game === 'trivia') {
        const result = await fetchTriviaQuestions(
          room.settings.language,
          room.settings.triviaRounds,
          room.settings.triviaCategory,
          room.settings.triviaDifficulty,
          room.code
        );
        const firstQ = result.questions[0];
        const now = Date.now();
        const gs: TriviaGameState = {
          type: 'trivia',
          stage: 'question',
          round: 1,
          totalRounds: result.questions.length,
          category: room.settings.triviaCategory,
          difficulty: room.settings.triviaDifficulty,
          dataSource: result.source,
          questions: result.questions,
          currentQuestion: {
            id: firstQ.id,
            category: firstQ.category,
            difficulty: firstQ.difficulty,
            question: firstQ.question,
            options: firstQ.options,
            source: firstQ.source,
          },
          correctIndex: firstQ.correctIndex,
          answers: {},
          roundStartedAt: now,
          roundEndsAt: now + TRIVIA_QUESTION_MS,
        };
        room.gameState = gs;
        await roomManager.saveRoom(room);
        emitRoomState(io, room);
        scheduleRoomTimer(room.code, TRIVIA_QUESTION_MS, () => advanceTrivia(io, room.code));
        logger.info({ roomCode: room.code, game, source: result.source, rounds: gs.totalRounds }, 'Game started');
      } else if (game === 'imposter') {
        const remotePack = await getRemoteContentPack();
        const pick = await pickFreshImposterWord(
          room.code,
          room.settings.language,
          remotePack.imposterWords[room.settings.language]
        );
        const imposter = contestants[crypto.randomInt(0, contestants.length)];
        const now = Date.now();
        const gs: ImposterGameState = {
          type: 'imposter',
          stage: 'reveal',
          round: 1,
          category: pick.category,
          secretWord: pick.word,
          imposterId: imposter.id,
          votes: {},
          readyToVote: [],
          endsAt: now + IMPOSTER_REVEAL_MS,
          eliminatedId: null,
          imposterWon: null,
          wordRevealed: false,
        };
        room.gameState = gs;
        await roomManager.saveRoom(room);
        emitRoomState(io, room);
        scheduleRoomTimer(room.code, IMPOSTER_REVEAL_MS, () => advanceImposter(io, room.code));
        logger.info({ roomCode: room.code, game, category: pick.category }, 'Game started');
      } else if (game === 'draw') {
        const drawerOrder = contestants.map((p) => p.id);
        const totalRounds = Math.min(8, drawerOrder.length * room.settings.drawRoundsPerPlayer);
        const remotePack = await getRemoteContentPack();
        const pick = await pickFreshDrawWord(
          room.code,
          room.settings.language,
          remotePack.drawWords[room.settings.language]
        );
        const now = Date.now();
        const gs: DrawGameState = {
          type: 'draw',
          stage: 'drawing',
          round: 1,
          totalRounds,
          drawerOrder,
          currentDrawerId: drawerOrder[0],
          secretWord: pick.word,
          hint: buildWordHint(pick.word),
          category: pick.category,
          strokes: [],
          guesses: [],
          correctGuessers: [],
          roundStartedAt: now,
          endsAt: now + DRAW_ROUND_MS,
        };
        room.gameState = gs;
        await roomManager.saveRoom(room);
        emitRoomState(io, room);
        scheduleRoomTimer(room.code, DRAW_ROUND_MS, () => advanceDraw(io, room.code));
        logger.info({ roomCode: room.code, game, totalRounds }, 'Game started');
      } else if (game === 'likely') {
        const { items: prompts } = await pickFreshItems({
          scopeKey: `seen:likely:${room.code}:${room.settings.language}`,
          pool: MOST_LIKELY_PROMPTS[room.settings.language],
          getId: (p) => p,
          amount: 5,
        });
        const gs: LikelyGameState = {
          type: 'likely',
          stage: 'vote',
          round: 1,
          totalRounds: prompts.length,
          prompts,
          currentPrompt: prompts[0],
          votes: {},
          winnerIds: [],
          endsAt: Date.now() + LIKELY_VOTE_MS,
        };
        room.gameState = gs;
        await roomManager.saveRoom(room);
        emitRoomState(io, room);
        scheduleRoomTimer(room.code, LIKELY_VOTE_MS, () => finalizeLikelyVote(io, room.code));
        logger.info({ roomCode: room.code, game, totalRounds: gs.totalRounds }, 'Game started');
      } else if (game === 'duel') {
        const gs: DuelGameState = {
          type: 'duel',
          stage: 'wait',
          round: 1,
          totalRounds: 5,
          goAt: 0,
          roundWinnerId: null,
          results: {},
        };
        room.gameState = gs;
        await roomManager.saveRoom(room);
        emitRoomState(io, room);
        const delayMs = 2000 + crypto.randomInt(0, 3000);
        scheduleRoomTimer(room.code, delayMs, () => triggerDuelGo(io, room.code));
        logger.info({ roomCode: room.code, game, totalRounds: gs.totalRounds }, 'Game started');
      }

      if (typeof ack === 'function') ack({ ok: true });
    });

    // ---------------- REACTION DUEL ----------------
    socket.on('duel:tap', async (payload, ack) => {
      if (!socketRateLimiter.allow(socket.id, 'duel:tap', 8, 2_000)) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = RoomActionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'duel') return fail(ack, 'INVALID_STATE');
      const gs = room.gameState;
      const player = room.players.find((p) => p.id === meta.playerId);
      if (!player || player.isSpectator) return fail(ack, 'SPECTATOR');
      if (gs.results[player.id]) return fail(ack, 'ALREADY_ANSWERED');

      if (gs.stage === 'wait') {
        gs.results[player.id] = { falseStart: true, points: 0 };
        await roomManager.saveRoom(room);
        emitRoomState(io, room);
        if (typeof ack === 'function') ack({ ok: true, falseStart: true });
        return;
      }

      if (gs.stage === 'go') {
        const ms = Math.max(1, Date.now() - gs.goAt);
        const orderIndex = Object.values(gs.results).filter((r) => !r.falseStart).length;
        const points = Math.max(200, Math.round(700 - orderIndex * 150 - Math.min(300, ms / 4)));
        gs.results[player.id] = { falseStart: false, ms, points };
        player.score += points;
        if (!gs.roundWinnerId) gs.roundWinnerId = player.id;
        await roomManager.saveRoom(room);
        emitRoomState(io, room);

        const connected = getActiveContestants(room).filter((p) => p.connected);
        if (connected.length > 0 && connected.every((p) => gs.results[p.id])) {
          await finishDuelRound(io, room.code);
        }
        if (typeof ack === 'function') ack({ ok: true, ms, points });
      }
    });

    // ---------------- MOST LIKELY TO ----------------
    socket.on('likely:vote', async (payload, ack) => {
      if (!socketRateLimiter.allow(socket.id, 'likely:vote', 6, 5_000)) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = ImposterVoteSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'likely') return fail(ack, 'INVALID_STATE');
      const gs = room.gameState;
      if (gs.stage !== 'vote') return fail(ack, 'VOTING_CLOSED');

      const voter = room.players.find((p) => p.id === meta.playerId);
      if (!voter || voter.isSpectator) return fail(ack, 'SPECTATOR');
      const targetExists = getActiveContestants(room).some((p) => p.id === parsed.data.targetPlayerId);
      if (!targetExists) return fail(ack, 'INVALID_TARGET');

      gs.votes[voter.id] = parsed.data.targetPlayerId;
      await roomManager.saveRoom(room);
      emitRoomState(io, room);

      const connected = getActiveContestants(room).filter((p) => p.connected);
      if (connected.length > 0 && connected.every((p) => gs.votes[p.id])) {
        await finalizeLikelyVote(io, room.code);
      }

      if (typeof ack === 'function') ack({ ok: true });
    });

    // ---------------- TRIVIA ----------------
    socket.on('trivia:answer', async (payload, ack) => {
      if (!socketRateLimiter.allow(socket.id, 'trivia:answer', 4, 3000)) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = TriviaAnswerSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'trivia') return fail(ack, 'INVALID_STATE');
      const gs = room.gameState;
      if (gs.stage !== 'question') return fail(ack, 'ROUND_CLOSED');

      const player = room.players.find((p) => p.id === meta.playerId);
      if (!player || player.isSpectator) return fail(ack, 'SPECTATOR');
      if (gs.answers[player.id]) return fail(ack, 'ALREADY_ANSWERED');

      const now = Date.now();
      const remaining = Math.max(0, gs.roundEndsAt - now);
      const isCorrect = parsed.data.optionIndex === gs.correctIndex;
      const points = calculateTriviaPoints(isCorrect, remaining, TRIVIA_QUESTION_MS);

      gs.answers[player.id] = {
        optionIndex: parsed.data.optionIndex,
        answeredAt: now,
        points,
      };

      if (isCorrect) {
        player.score += points;
        player.streak += 1;
        if (remaining > TRIVIA_QUESTION_MS * 0.7) {
          player.stats.fastAnswers += 1;
        }
      } else {
        player.streak = 0;
      }

      await roomManager.saveRoom(room);
      emitRoomState(io, room);

      // End round early once all connected active contestants have answered
      const connectedContestants = getActiveContestants(room).filter((p) => p.connected);
      if (connectedContestants.length > 0 && connectedContestants.every((p) => gs.answers[p.id])) {
        await advanceTrivia(io, room.code);
      }

      if (typeof ack === 'function') ack({ ok: true });
    });

    // ---------------- IMPOSTER ----------------
    socket.on('imposter:startVoting', async (payload, ack) => {
      if (!socketRateLimiter.allow(socket.id, 'imposter:startVoting', 6, 5_000)) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = RoomActionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'imposter') return fail(ack, 'INVALID_STATE');
      const gs = room.gameState;
      if (gs.stage !== 'discuss') return fail(ack, 'INVALID_STAGE');

      if (room.hostPlayerId === meta.playerId) {
        await advanceImposter(io, room.code);
      } else {
        if (!gs.readyToVote.includes(meta.playerId)) {
          gs.readyToVote.push(meta.playerId);
        }
        const contestants = getActiveContestants(room).filter((p) => p.connected);
        if (gs.readyToVote.length >= Math.ceil(contestants.length / 2)) {
          await advanceImposter(io, room.code);
        } else {
          await roomManager.saveRoom(room);
          emitRoomState(io, room);
        }
      }

      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('imposter:vote', async (payload, ack) => {
      if (!socketRateLimiter.allow(socket.id, 'imposter:vote', 6, 5_000)) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = ImposterVoteSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'imposter') return fail(ack, 'INVALID_STATE');
      const gs = room.gameState;
      if (gs.stage !== 'vote') return fail(ack, 'VOTING_CLOSED');

      const voter = room.players.find((p) => p.id === meta.playerId);
      if (!voter || voter.isSpectator) return fail(ack, 'SPECTATOR');

      const targetExists = getActiveContestants(room).some((p) => p.id === parsed.data.targetPlayerId);
      if (!targetExists) return fail(ack, 'INVALID_TARGET');

      gs.votes[voter.id] = parsed.data.targetPlayerId;
      await roomManager.saveRoom(room);
      emitRoomState(io, room);

      const connectedContestants = getActiveContestants(room).filter((p) => p.connected);
      if (connectedContestants.length > 0 && connectedContestants.every((p) => gs.votes[p.id])) {
        await finalizeImposterVote(io, room.code);
      }

      if (typeof ack === 'function') ack({ ok: true });
    });

    // ---------------- DRAW & GUESS ----------------
    socket.on('draw:stroke', async (payload) => {
      if (!socketRateLimiter.allow(socket.id, 'draw:stroke', 45, 1000)) return;
      const parsed = DrawStrokeSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return;

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'draw') return;
      const gs = room.gameState;
      if (gs.stage !== 'drawing' || gs.currentDrawerId !== meta.playerId) return;

      // Cap total stored strokes to protect Redis memory
      if (gs.strokes.length < 300) {
        gs.strokes.push(parsed.data.stroke);
        await roomManager.saveRoom(room);
      }

      // Broadcast stroke delta directly for low-latency canvas rendering
      socket.to(room.code).emit('draw:stroke', parsed.data.stroke);
    });

    socket.on('draw:clear', async (payload) => {
      if (!socketRateLimiter.allow(socket.id, 'draw:clear', 5, 2000)) return;
      const parsed = RoomActionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return;

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'draw') return;
      const gs = room.gameState;
      if (gs.stage !== 'drawing' || gs.currentDrawerId !== meta.playerId) return;

      gs.strokes = [];
      await roomManager.saveRoom(room);
      io.to(room.code).emit('draw:clear');
    });

    socket.on('draw:undo', async (payload) => {
      if (!socketRateLimiter.allow(socket.id, 'draw:undo', 10, 2000)) return;
      const parsed = RoomActionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return;

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'draw') return;
      const gs = room.gameState;
      if (gs.stage !== 'drawing' || gs.currentDrawerId !== meta.playerId) return;
      if (gs.strokes.length === 0) return;

      gs.strokes.pop();
      await roomManager.saveRoom(room);
      emitRoomState(io, room);
    });

    socket.on('draw:guess', async (payload, ack) => {
      if (!socketRateLimiter.allow(socket.id, 'draw:guess', 6, 3000)) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = DrawGuessSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room || !room.gameState || room.gameState.type !== 'draw') return fail(ack, 'INVALID_STATE');
      const gs = room.gameState;
      if (gs.stage !== 'drawing') return fail(ack, 'ROUND_CLOSED');

      const player = room.players.find((p) => p.id === meta.playerId);
      if (!player || player.isSpectator) return fail(ack, 'SPECTATOR');
      if (player.id === gs.currentDrawerId) return fail(ack, 'DRAWER_CANNOT_GUESS');
      if (gs.correctGuessers.includes(player.id)) return fail(ack, 'ALREADY_GUESSED');

      const isCorrect = isGuessMatch(parsed.data.text, gs.secretWord);

      const message = {
        id: crypto.randomUUID(),
        playerId: player.id,
        playerName: player.name,
        text: isCorrect ? '✓' : parsed.data.text, // Mask exact word in public feed once guessed!
        isCorrect,
        timestamp: Date.now(),
      };
      gs.guesses.push(message);

      if (isCorrect) {
        const remaining = Math.max(0, gs.endsAt - Date.now());
        const { guesserPoints, drawerPoints } = calculateDrawGuessPoints(
          gs.correctGuessers.length,
          remaining,
          DRAW_ROUND_MS
        );
        gs.correctGuessers.push(player.id);
        player.score += guesserPoints;
        player.stats.correctGuesses += 1;

        const drawer = room.players.find((p) => p.id === gs.currentDrawerId);
        if (drawer) {
          drawer.score += drawerPoints;
          drawer.stats.drawWins += 1;
        }
      }

      await roomManager.saveRoom(room);
      emitRoomState(io, room);

      // End round early if all eligible guessers guessed correctly
      const eligible = getActiveContestants(room).filter(
        (p) => p.id !== gs.currentDrawerId && p.connected
      );
      if (eligible.length > 0 && eligible.every((p) => gs.correctGuessers.includes(p.id))) {
        await advanceDraw(io, room.code);
      }

      if (typeof ack === 'function') ack({ ok: true, isCorrect });
    });

    // ---------------- REACTIONS (Players & Spectators) ----------------
    socket.on('reaction:send', async (payload) => {
      if (!socketRateLimiter.allow(socket.id, 'reaction:send', 5, 2000)) return;
      const parsed = ReactionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return;

      const room = await roomManager.getRoom(parsed.data.roomCode);
      if (!room) return;
      const player = room.players.find((p) => p.id === meta.playerId);
      if (!player) return;

      io.to(room.code).emit('reaction:new', {
        id: crypto.randomUUID(),
        emoji: parsed.data.emoji,
        playerName: player.name,
        isSpectator: player.isSpectator,
        x: Math.round(10 + Math.random() * 80),
      });
    });

    // ---------------- HOST MODERATION (KICK & SKIP) ----------------
    socket.on('room:kick', async (payload, ack) => {
      if (!socketRateLimiter.allow(socket.id, 'room:kick', 8, 5_000)) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = KickPlayerSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const { room, kickedSocketId } = await roomManager.kickPlayer(
        parsed.data.roomCode,
        meta.playerId,
        socket.id,
        parsed.data.targetPlayerId
      );
      if (!room) return fail(ack, 'FORBIDDEN');

      if (kickedSocketId) {
        io.to(kickedSocketId).emit('room:kicked', { roomCode: room.code });
        const targetSocket = io.sockets.sockets.get(kickedSocketId);
        if (targetSocket) {
          await targetSocket.leave(room.code);
        }
      }
      emitRoomState(io, room);
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('room:skipRound', async (payload, ack) => {
      if (!socketRateLimiter.allow(socket.id, 'room:skipRound', 6, 5_000)) {
        return fail(ack, 'RATE_LIMITED');
      }
      const parsed = RoomActionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const room = await roomManager.getRoom(parsed.data.roomCode);
      const actor = room?.players.find((p) => p.id === meta.playerId);
      if (!room || !actor || actor.socketId !== socket.id || room.hostPlayerId !== meta.playerId) {
        return fail(ack, 'FORBIDDEN');
      }
      if (!room.gameState) return fail(ack, 'INVALID_STATE');

      if (room.gameState.type === 'trivia') {
        await advanceTrivia(io, room.code);
      } else if (room.gameState.type === 'likely') {
        await advanceLikely(io, room.code);
      } else if (room.gameState.type === 'draw') {
        await advanceDraw(io, room.code);
      }
      if (typeof ack === 'function') ack({ ok: true });
    });

    // ---------------- EXPLICIT LEAVE ----------------
    socket.on('room:leave', async (payload, ack) => {
      const parsed = RoomActionSchema.safeParse(payload);
      if (!parsed.success || !meta.playerId) return fail(ack, 'INVALID_PAYLOAD');

      const { room, deleted } = await roomManager.removePlayer(
        parsed.data.roomCode,
        meta.playerId,
        socket.id
      );
      await socket.leave(parsed.data.roomCode);
      meta.roomCode = undefined;
      meta.playerId = undefined;

      if (deleted) {
        clearRoomTimer(parsed.data.roomCode);
      } else if (room) {
        emitRoomState(io, room);
      }
      if (typeof ack === 'function') ack({ ok: true });
    });

    // ---------------- DISCONNECT ----------------
    socket.on('disconnect', async () => {
      socketRateLimiter.cleanupSocket(socket.id);
      if (meta.roomCode) {
        const result = await roomManager.markDisconnected(meta.roomCode, socket.id);
        if (result) {
          emitRoomState(io, result.room);
        }
      }
      logger.debug({ socketId: socket.id, roomCode: meta.roomCode }, 'Socket disconnected');
    });
  });
}
